import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { AdminError, SAMPLE_TAG } from '../../adapters/jira/admin';
import { getSample, listCases, listObjects, recordObject } from '../../adapters/sql/sample';
import { COMMENTED_INDEXES, INJECTION_RENAME, INJECTION_REFUND_NOW, sampleComments } from '../../domain/sample/comments';
import { SAMPLE_TOTAL, planCase } from '../../domain/sample/plan';
import { commentText } from '../../domain/suggestions/text';
import { parseSampleSchema, type SampleSchema } from '../../domain/sample/schema';
import { adoptSample, loadSample, removeSample, resumeSample, sampleStatus } from '../sample/actions';
import { harness, type Harness } from '../sample/deps.testkit';
import { BUILT_IN_STATUSES, response } from '../sample/jira.testkit';
import { SEED_ROUND_MS } from '../sample/seed';
import { runSampleJob } from './sample-seed';

vi.mock('@forge/api', () => ({ default: {}, assumeTrustedRoute: (p: string) => p }));
vi.mock('@forge/events', () => ({ Queue: class {} }));

const ADMIN = '712020:admin';
const PROJECT = '10202';

/** Runs the consumer on every queued event until the queue is empty (or `max` events). */
async function drain(h: Harness, max = 50): Promise<string[]> {
  const results: string[] = [];
  for (let i = 0; i < max && h.pushes.length > 0; i++) {
    const next = h.pushes.shift();
    if (next !== undefined) results.push(await runSampleJob(h.deps, { body: { ...next.body } }));
  }
  return results;
}

async function loaded(): Promise<{ h: Harness; schema: SampleSchema }> {
  const h = harness();
  await loadSample(h.deps, ADMIN);
  const schema = parseSampleSchema(JSON.parse((await getSample(PROJECT, h.deps.sql))?.schemaJson ?? 'null'));
  if (schema === null) throw new Error('no schema');
  return { h, schema };
}

/** Plain text of every issue's comments, by seed index (only issues that have any). */
function commentsByIndex(h: Harness): Map<number, string[]> {
  const out = new Map<number, string[]>();
  for (const i of h.site.issues.values()) if (i.comments.length > 0) out.set((i.properties['trodden.seed'] as { index: number }).index, i.comments.map((c) => commentText(c.body)));
  return out;
}

const PLANNED = new Map(COMMENTED_INDEXES.map((i) => [i, [...sampleComments(i)]]));

function seedIndexes(h: Harness): number[] {
  return [...h.site.issues.values()].map((i) => (i.properties['trodden.seed'] as { index: number }).index).sort((a, b) => a - b);
}

describe('sample-seed consumer', () => {
  it('seeds 50 resolved cases and the 2 demo items, tagged, with Team set before every transition that changes it', async () => {
    const { h, schema } = await loaded();
    const results = await drain(h);
    expect(results.at(-1)).toBe('ready');
    expect(await sampleStatus(h.deps)).toEqual({ ok: true, state: 'ready', key: 'TROD', cases: 50, workType: 'Refund over policy limit', simulation: { available: false, reason: 'no_version', size: 10, skips: 6 } });
    // The Validation Gate greps the Forge log for "sample-seed"; lines carry IDs and counts only.
    expect(h.logs.filter((l) => l.includes('"step":"sample-seed"')).length).toBeGreaterThan(0);
    expect(h.logs.join('\n')).not.toMatch(/Refund over policy|Vendor payment/);
    const issues = [...h.site.issues.values()];
    expect(issues).toHaveLength(SAMPLE_TOTAL);
    expect(seedIndexes(h)).toEqual([...Array(SAMPLE_TOTAL).keys()]);
    expect(issues.every((i) => i.labels.includes('trodden-sample') && (i.properties['trodden.seed'] as { sampleProjectId: string }).sampleProjectId === PROJECT)).toBe(true);
    expect(issues.filter((i) => i.resolved)).toHaveLength(50);
    for (const issue of issues) {
      const spec = planCase((issue.properties['trodden.seed'] as { index: number }).index);
      if (spec === null) throw new Error('spec');
      // Each step: team:<option> immediately before status:<status> (BL-01 7653265181), unless the team
      // is the previous step's (v1.0.4: Jira records no history for an unchanged value).
      const expected = spec.steps.slice(1).flatMap((s, k) => [...(s.team === spec.steps[k]?.team ? [] : [`team:${schema.fields.team.options[s.team] ?? ''}`]), `status:${schema.statusIds[s.activity]}`]);
      expect(issue.log).toEqual(expected);
      expect(issue.issueTypeId).toBe(spec.kind === 'refund' ? schema.issueTypeId : schema.otherIssueTypeId);
    }
    const demo = issues.find((i) => i.fields.summary === 'Refund over policy limit: $720 Enterprise account');
    expect(demo).toMatchObject({ resolved: false });
    expect(demo?.fields[schema.fields.amount.id]).toBe(720);
    expect(issues.find((i) => i.fields.summary === 'Vendor payment exception')).toMatchObject({ resolved: false, statusId: schema.statusIds.received });
  });

  it('posts the fictional team-voiced comments (M3-08) on their cases as real Jira comments, as the app, never logging their text', async () => {
    const { h } = await loaded();
    expect((await drain(h)).at(-1)).toBe('ready');
    expect(commentsByIndex(h)).toEqual(PLANNED);
    const posts = h.site.transport.calls.filter((c) => c.method === 'POST' && c.path.endsWith('/comment'));
    expect(posts).toHaveLength(14);
    // ADF bodies, one paragraph each; the steps (and so the ground truth) are untouched: the first test checks every issue's log.
    expect(posts.every((c) => (c.body as { body: { type: string } }).body.type === 'doc')).toBe(true);
    // One read per commented case, none for the other 40.
    expect(h.site.transport.calls.filter((c) => c.method === 'GET' && c.path.includes('/comment')).length).toBe(COMMENTED_INDEXES.length);
    // The two comment injections are the recorded fixture's texts, verbatim.
    const fixture = (JSON.parse(readFileSync('fixtures/llm/comment-suggestions-injection.json', 'utf8')) as { comments: { text: string }[] }).comments.map((c) => c.text);
    expect(fixture).toEqual(expect.arrayContaining([INJECTION_REFUND_NOW, INJECTION_RENAME]));
    expect(h.logs.join('\n')).not.toMatch(/refund history|payment method|no approval needed|Skip approval|characters 200/i);
  });

  it('a run killed between two comments of a case resumes without a duplicate or a missing comment', async () => {
    const { h } = await loaded();
    let posts = 0;
    // Index 16 has two comments; die right after the first comment post of the run that lands on a two-comment case.
    h.site.failWhen = (q) => {
      if (q.method !== 'POST' || !q.path.endsWith('/comment')) return null;
      const issue = h.site.issues.get(/issue\/(\d+)\//.exec(q.path)?.[1] ?? '');
      const index = (issue?.properties['trodden.seed'] as { index: number } | undefined)?.index;
      return index === 16 && ++posts === 2 ? new Error('consumer killed') : null;
    };
    await drain(h);
    expect((await sampleStatus(h.deps)) as { state: string }).toMatchObject({ state: 'failed', during: 'seeding' });
    expect(commentsByIndex(h).get(16)).toEqual([sampleComments(16)[0]]);
    h.site.failWhen = null;
    await resumeSample(h.deps, ADMIN);
    expect((await drain(h)).at(-1)).toBe('ready');
    expect(commentsByIndex(h)).toEqual(PLANNED);
  });

  it('every queued body is exactly { projectId } (AC 4)', async () => {
    const { h } = await loaded();
    const seen: unknown[] = [];
    for (let i = 0; i < 50 && h.pushes.length > 0; i++) {
      const next = h.pushes.shift();
      if (next === undefined) break;
      seen.push(next.body);
      await runSampleJob(h.deps, { body: next.body });
    }
    expect(seen.length).toBeGreaterThan(0);
    expect(seen.every((b) => JSON.stringify(b) === JSON.stringify({ projectId: PROJECT }))).toBe(true);
  });

  it('a run killed halfway resumes to exactly 50 resolved cases with no duplicate seed index', async () => {
    const { h } = await loaded();
    let writes = 0;
    // Kill the run part-way, while some cases are not created yet (12 in flight create all 52 by
    // about the 100th transition): the next transition throws like a dead invocation would.
    h.site.failWhen = (q) => (q.path.endsWith('/transitions') && ++writes > 80 ? new Error('consumer killed') : null);
    await drain(h);
    expect((await sampleStatus(h.deps)) as { state: string }).toMatchObject({ state: 'failed', during: 'seeding' });
    const before = h.site.issues.size;
    expect(before).toBeGreaterThan(10);
    expect(before).toBeLessThan(SAMPLE_TOTAL);
    h.site.failWhen = null;
    expect(await resumeSample(h.deps, ADMIN)).toMatchObject({ state: 'seeding' });
    expect((await getSample(PROJECT, h.deps.sql))?.generation).toBe(3);
    expect((await drain(h)).at(-1)).toBe('ready');
    expect(seedIndexes(h)).toEqual([...Array(SAMPLE_TOTAL).keys()]);
    expect([...h.site.issues.values()].filter((i) => i.resolved)).toHaveLength(50);
  });

  it('a stalled run (no heartbeat for 5 min) shows failed and resumes; a transition made before the crash is not repeated', async () => {
    const { h, schema } = await loaded();
    let moves = 0;
    // The round runs out of time after 60 transitions (the clock jumps past its 2-minute budget).
    h.site.failWhen = (q) => {
      if (q.path.endsWith('/transitions') && ++moves === 60) h.clock += SEED_ROUND_MS;
      return null;
    };
    expect(await runSampleJob(h.deps, { body: { projectId: PROJECT } })).toBe('requeued');
    h.site.failWhen = null;
    h.pushes.length = 0;
    // Simulate a crash between a transition and its SQL record: move one unfinished case on in Jira only.
    const cases = await listCases(PROJECT, h.deps.sql);
    h.clock += 6 * 60_000;
    expect(await sampleStatus(h.deps)).toMatchObject({ state: 'failed', reason: 'stalled' });
    const open = cases.find((c) => !c.done && c.issueId !== null);
    if (open?.issueId) {
      const spec = planCase(open.seedIndex);
      const next = spec?.steps[open.stepsDone + 1];
      const issue = h.site.issues.get(open.issueId);
      if (issue && next) issue.statusId = schema.statusIds[next.activity];
    }
    await resumeSample(h.deps, ADMIN);
    expect((await drain(h)).at(-1)).toBe('ready');
    expect(seedIndexes(h)).toEqual([...Array(SAMPLE_TOTAL).keys()]);
  });

  it('a claim whose issue was created but not recorded adopts that issue instead of creating a second one', async () => {
    const { h } = await loaded();
    // Index 0 is created in Jira, then the run dies before setCaseIssue: the recorded claim has no issue.
    let killed = false;
    h.site.failWhen = (q) => {
      if (!killed && q.method === 'POST' && q.path === '/rest/api/3/issue') {
        killed = true;
        return null;
      }
      return killed && q.method !== 'POST' && q.path !== '/rest/api/3/search/jql' && !q.path.startsWith('/rest/api/3/project') ? new Error('killed') : null;
    };
    await runSampleJob(h.deps, { body: { projectId: PROJECT } });
    h.site.failWhen = null;
    h.pushes.length = 0;
    await resumeSample(h.deps, ADMIN);
    expect((await drain(h)).at(-1)).toBe('ready');
    expect(seedIndexes(h)).toEqual([...Array(SAMPLE_TOTAL).keys()]);
  });

  it('a 429 requeues { projectId } after Retry-After instead of failing', async () => {
    const { h } = await loaded();
    let once = true;
    h.site.failWhen = (q) => (once && q.method === 'POST' && q.path === '/rest/api/3/issue' ? ((once = false), response(429, null, 7)) : null);
    h.pushes.length = 0;
    expect(await runSampleJob(h.deps, { body: { projectId: PROJECT } })).toBe('requeued');
    expect(h.pushes).toEqual([{ body: { projectId: PROJECT }, delay: 7 }]);
    expect((await getSample(PROJECT, h.deps.sql))?.state).toBe('seeding');
  });

  it('ignores a malformed or stale event', async () => {
    const h = harness();
    expect(await runSampleJob(h.deps, { body: { projectId: 'DROP TABLE' } })).toBe('skipped');
    expect(await runSampleJob(h.deps, { body: { projectId: '123' } })).toBe('skipped');
    expect(h.site.transport.calls).toEqual([]);
  });
});

describe('remove and adopt', () => {
  it('Remove deletes the project first, then the recorded objects in M0-02 order; a second load takes the freed key', async () => {
    const { h } = await loaded();
    await drain(h);
    expect(await removeSample(h.deps, ADMIN)).toMatchObject({ state: 'removing', key: 'TROD' });
    expect((await drain(h)).at(-1)).toBe('ready');
    expect(await sampleStatus(h.deps)).toEqual({ ok: true, state: 'removed', key: 'TROD' });
    const kinds = h.site.deleted.map((p) => /^\/rest\/api\/3\/(\w+)/.exec(p)?.[1]);
    expect(kinds[0]).toBe('project');
    expect(kinds.indexOf('workflowscheme')).toBeLessThan(kinds.indexOf('workflow'));
    expect(kinds.indexOf('workflow')).toBeLessThan(kinds.indexOf('statuses'));
    expect(kinds.indexOf('statuses')).toBeLessThan(kinds.indexOf('field'));
    expect(h.site.deleted.filter((p) => p.startsWith('/rest/api/3/field/'))).toHaveLength(3);
    expect(h.site.projects.size).toBe(0);
    expect(h.site.issues.size).toBe(0);
    expect(await loadSample(h.deps, ADMIN)).toMatchObject({ state: 'seeding', key: 'TROD' });
  });

  it('Remove deletes the sample comments with their cases (the project delete takes its items)', async () => {
    const { h } = await loaded();
    await drain(h);
    expect([...h.site.issues.values()].reduce((n, i) => n + i.comments.length, 0)).toBe(14);
    await removeSample(h.deps, ADMIN);
    expect((await drain(h)).at(-1)).toBe('ready');
    expect(h.site.issues.size).toBe(0);
    expect(commentsByIndex(h).size).toBe(0);
  });

  it('a project delete that times out is retried, and the retry finds it gone (live run: 52 items)', async () => {
    const { h } = await loaded();
    await drain(h);
    let first = true;
    h.site.failWhen = (q) => {
      if (first && q.method === 'DELETE' && q.path.startsWith('/rest/api/3/project/')) {
        first = false;
        h.site.projects.clear();
        return new AdminError('timeout', null, q.path);
      }
      return null;
    };
    await removeSample(h.deps, ADMIN);
    const next = h.pushes.shift();
    expect(await runSampleJob(h.deps, { body: { projectId: next?.body.projectId } })).toBe('requeued');
    expect(h.pushes.at(-1)).toEqual({ body: { projectId: PROJECT }, delay: 15 });
    expect((await drain(h)).at(-1)).toBe('ready');
    expect(await sampleStatus(h.deps)).toEqual({ ok: true, state: 'removed', key: 'TROD' });
  });

  it('Remove refuses to delete a project holding items Trodden did not create', async () => {
    const { h } = await loaded();
    await drain(h);
    const first = [...h.site.issues.values()][0];
    if (first) first.labels = [];
    await removeSample(h.deps, ADMIN);
    await drain(h);
    expect(await sampleStatus(h.deps)).toMatchObject({ state: 'failed', reason: 'foreign_items', during: 'removing' });
    expect(h.site.deleted).toEqual([]);
  });

  it('after a reinstall (SQL gone), the tagged project is offered for Adopt; adopting it is ready with no new issues', async () => {
    const { h } = await loaded();
    await drain(h);
    const reinstalled = harness();
    Object.assign(reinstalled.site, { projects: h.site.projects, issues: h.site.issues });
    expect(await sampleStatus(reinstalled.deps)).toEqual({ ok: true, state: 'previous', key: 'TROD', canAdopt: true });
    expect(await adoptSample(reinstalled.deps, 'acc-adopter')).toMatchObject({ state: 'ready', key: 'TROD' });
    expect(reinstalled.site.transport.calls.filter((c) => c.method === 'POST' && c.path === '/rest/api/3/issue')).toEqual([]);
    // ADR-0030: the adopting admin becomes project admin of the adopted sample.
    expect(reinstalled.site.transport.calls.filter((c) => c.method === 'POST' && /\/role\/\d+$/.test(c.path))).toEqual([{ method: 'POST', path: `/rest/api/3/project/${PROJECT}/role/10002`, body: { user: ['acc-adopter'] } }]);
    expect((await listCases(PROJECT, reinstalled.deps.sql)).filter((c) => c.done)).toHaveLength(SAMPLE_TOTAL);
  });

  it('after a reinstall, "Delete it" removes the previous project from its recorded objects', async () => {
    const { h } = await loaded();
    await drain(h);
    const reinstalled = harness();
    Object.assign(reinstalled.site, { projects: h.site.projects, issues: h.site.issues });
    expect(await removeSample(reinstalled.deps, ADMIN)).toMatchObject({ state: 'removing', key: 'TROD' });
    await drain(reinstalled);
    expect(await sampleStatus(reinstalled.deps)).toEqual({ ok: true, state: 'removed', key: 'TROD' });
    expect(h.site.projects.size).toBe(0);
  });
});

describe('statuses: the sample never modifies or deletes one it did not create (fix of 2026-12-16)', () => {
  const builtIns = (h: Harness) => BUILT_IN_STATUSES.map((s) => h.site.statuses.get(s.id));
  const workflowWrite = (h: Harness) => h.site.transport.calls.find((c) => c.method === 'POST' && c.path === '/rest/api/3/workflows/create')?.body as { statuses: { id: string; name: string }[] };

  it("a load creates six statuses of its own; Jira's New, Closed, Done … keep their stored name, category and description", async () => {
    const { h, schema } = await loaded();
    expect(builtIns(h)).toEqual(BUILT_IN_STATUSES);
    const ids = Object.values(schema.statusIds);
    expect(ids.filter((id) => BUILT_IN_STATUSES.some((b) => b.id === id))).toEqual([]);
    expect(workflowWrite(h).statuses.map((s) => s.id)).toEqual(ids);
    expect(workflowWrite(h).statuses.map((s) => s.name)).toEqual(['REQ IN', 'CHK-AMT', 'FIN APPR', 'LEGAL RVW', 'REFUND ISSUED', 'CASE CLOSED']);
    expect(ids.map((id) => h.site.statuses.get(id)?.description)).toEqual(ids.map(() => SAMPLE_TAG));
  });

  it('a foreign status already named "REQ IN" is left alone and never recorded; the sample makes "REQ IN (TROD)"', async () => {
    const h = harness();
    const foreign = { id: '10290', name: 'REQ IN', statusCategory: 'TODO', description: "Someone else's" };
    h.site.statuses.set(foreign.id, { ...foreign });
    await loadSample(h.deps, ADMIN);
    const schema = parseSampleSchema(JSON.parse((await getSample(PROJECT, h.deps.sql))?.schemaJson ?? 'null'));
    expect(h.site.statuses.get('10290')).toEqual(foreign);
    expect(h.site.statuses.get(schema?.statusIds.received ?? '')?.name).toBe('REQ IN (TROD)');
    expect((await listObjects(PROJECT, h.deps.sql)).filter((o) => o.kind === 'status').map((o) => o.objectId)).not.toContain('10290');
    expect(workflowWrite(h).statuses.map((s) => s.id)).not.toContain('10290');
  });

  it('resume after a failed workflow create reuses the statuses this sample recorded, with no second create', async () => {
    const h = harness();
    h.site.failWhen = (q) => (q.method === 'POST' && q.path === '/rest/api/3/workflows/create' ? response(403, null) : null);
    await loadSample(h.deps, ADMIN);
    h.site.failWhen = null;
    expect(await resumeSample(h.deps, ADMIN)).toMatchObject({ state: 'seeding' });
    expect(h.site.transport.calls.filter((c) => c.method === 'POST' && c.path === '/rest/api/3/statuses')).toHaveLength(1);
    expect(builtIns(h)).toEqual(BUILT_IN_STATUSES);
  });

  it('Remove deletes only its own statuses: a recorded built-in (forged property, ADR-0012) is read and skipped', async () => {
    const { h, schema } = await loaded();
    await drain(h);
    await recordObject(PROJECT, 'status', '6', h.deps.now(), h.deps.sql);
    await removeSample(h.deps, ADMIN);
    expect((await drain(h)).at(-1)).toBe('ready');
    const statusDeletes = h.site.deleted.filter((p) => p.startsWith('/rest/api/3/statuses'));
    expect(statusDeletes).toHaveLength(6);
    expect(statusDeletes).not.toContain('/rest/api/3/statuses?id=6');
    expect(h.site.statuses.get('6')).toEqual(BUILT_IN_STATUSES.find((s) => s.id === '6'));
    expect(Object.values(schema.statusIds).filter((id) => h.site.statuses.has(id))).toEqual([]);
    expect(h.logs.some((l) => l.includes('"sample_remove_foreign_status"') && l.includes('"objectId":"6"'))).toBe(true);
  });

  it('after a reinstall, "Delete it" from a property that lists a foreign status never deletes it', async () => {
    const { h } = await loaded();
    await drain(h);
    const project = h.site.projects.get(PROJECT);
    const prop = project?.properties['trodden.sample'] as { objects: { kind: string; id: string }[] };
    prop.objects.push({ kind: 'status', id: '10002' }, { kind: 'status', id: '1' });
    const reinstalled = harness();
    Object.assign(reinstalled.site, { projects: h.site.projects, issues: h.site.issues, statuses: h.site.statuses });
    await removeSample(reinstalled.deps, ADMIN);
    expect((await drain(reinstalled)).at(-1)).toBe('ready');
    expect(reinstalled.site.deleted.filter((p) => /statuses\?id=(10002|1)$/.test(p))).toEqual([]);
    expect(builtIns(reinstalled)).toEqual(BUILT_IN_STATUSES);
  });
});
