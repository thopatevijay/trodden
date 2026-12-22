import { describe, expect, it, vi } from 'vitest';
import { SAMPLE_TAG } from '../../adapters/jira/admin';
import { getSample, listObjects, recordObject } from '../../adapters/sql/sample';
import { SAMPLE_TOTAL, planCase } from '../../domain/sample/plan';
import { parseSampleSchema, type SampleSchema } from '../../domain/sample/schema';
import { loadSample, removeSample, resumeSample, sampleStatus } from '../sample/actions';
import { harness, type Harness } from '../sample/deps.testkit';
import { recorded, response } from '../sample/jira.testkit';
import { runSampleJob } from './sample-seed';

vi.mock('@forge/api', () => ({ default: {}, assumeTrustedRoute: (p: string) => p }));
vi.mock('@forge/events', () => ({ Queue: class {} }));

/**
 * v1.0.4 (ADR-0021 amendment 2026-12-22): Load sample on a site that isn't the dev site. A peer
 * tester's run created the project, the schema and 12 items, then failed on the first seed step with
 * `jira_error` and nothing else in the log. These model the two causes that fit (other transition IDs,
 * a permission the app lacks) and the Team PUT, and pin what the page and the log say about each.
 */

const ADMIN = '712020:admin';
const PROJECT = '10202';

async function drain(h: Harness, max = 50): Promise<string[]> {
  const results: string[] = [];
  for (let i = 0; i < max && h.pushes.length > 0; i++) {
    const next = h.pushes.shift();
    if (next !== undefined) results.push(await runSampleJob(h.deps, { body: { ...next.body } }));
  }
  return results;
}

async function loaded(h: Harness = harness()): Promise<{ h: Harness; schema: SampleSchema }> {
  await loadSample(h.deps, ADMIN);
  const schema = parseSampleSchema(JSON.parse((await getSample(PROJECT, h.deps.sql))?.schemaJson ?? 'null'));
  if (schema === null) throw new Error('no schema');
  return { h, schema };
}

const failedLine = (h: Harness): Record<string, unknown> | undefined =>
  h.logs.map((l) => JSON.parse(l) as Record<string, unknown>).find((l) => l.event === 'sample_seed_failed');

/** A site whose Jira numbered the sample workflow's transitions itself: 101, 102 … instead of 11, 21 …. */
function renumbered(h: Harness): void {
  h.site.transitions = new Map([...h.site.transitions.values()].map((to, i) => [String(101 + i), to]));
}

describe('transition by target status (the tester site: transition IDs differ)', () => {
  it('seeds every case when Jira assigned other transition IDs than the ones the workflow create sent', async () => {
    const { h, schema } = await loaded();
    renumbered(h);
    expect((await drain(h)).at(-1)).toBe('ready');
    expect(h.site.issues.size).toBe(SAMPLE_TOTAL);
    expect([...h.site.issues.values()].filter((i) => i.resolved)).toHaveLength(50);
    for (const issue of h.site.issues.values()) {
      const spec = planCase((issue.properties['trodden.seed'] as { index: number }).index);
      expect(issue.log.filter((e) => e.startsWith('status:'))).toEqual(spec?.steps.slice(1).map((s) => `status:${schema.statusIds[s.activity]}`));
    }
    const posted = h.site.transport.calls.filter((c) => c.method === 'POST' && c.path.endsWith('/transitions')).map((c) => (c.body as { transition: { id: string } }).transition.id);
    expect(new Set(posted)).toEqual(new Set(['102', '103', '104', '105', '106']));
  });

  it('reads the transitions once per round, not once per item', async () => {
    const { h } = await loaded();
    const results = await drain(h);
    const rounds = results.length;
    expect(h.site.transport.calls.filter((c) => c.method === 'GET' && c.path.endsWith('/transitions'))).toHaveLength(rounds);
    expect(h.site.transport.calls.filter((c) => c.path.startsWith('/rest/api/3/mypermissions?'))).toHaveLength(rounds);
  });

  it('a status missing from the cached list is looked up once more on that item, then merged in', async () => {
    const { h, schema } = await loaded();
    // The first read leaves out the transition into "check" (as a site may for an item's own status).
    let first = true;
    h.site.failWhen = (q) => {
      if (!first || q.method !== 'GET' || !q.path.endsWith('/transitions')) return null;
      first = false;
      const r = recorded('A5.asApp.run3.json', 'GET', /transitions$/);
      const all = (r.body as { transitions: { to: { id: string } }[] }).transitions;
      const list = [...h.site.transitions].filter(([, to]) => to !== schema.statusIds.check).map(([id, to]) => ({ ...all[0], id, to: { ...all[0]?.to, id: to } }));
      return response(200, { ...(r.body as object), transitions: list });
    };
    expect((await drain(h)).at(-1)).toBe('ready');
    // One cached read per round, plus exactly one per-item retry for the missing status.
    const rounds = h.site.transport.calls.filter((c) => c.path.startsWith('/rest/api/3/mypermissions?')).length;
    expect(h.site.transport.calls.filter((c) => c.method === 'GET' && c.path.endsWith('/transitions'))).toHaveLength(rounds + 1);
  });

  it('transitions available but none into a step status is workflow_mismatch: it fails at once, logged with the status ID, no retry', async () => {
    const { h, schema } = await loaded();
    h.site.transitions = new Map([...h.site.transitions].filter(([, to]) => to !== schema.statusIds.check));
    expect(await drain(h)).toEqual(['failed']);
    expect(await sampleStatus(h.deps)).toMatchObject({ state: 'failed', reason: 'workflow_mismatch', during: 'seeding' });
    expect(failedLine(h)).toMatchObject({ code: 'workflow_mismatch', statusId: schema.statusIds.check, jiraPath: '/rest/api/3/issue/{id}/transitions', projectId: PROJECT });
    expect(h.logs.some((l) => l.includes('sample_seed_step_retry'))).toBe(false);
  });
});

describe('permission preflight (as the app, before any write of the round)', () => {
  it('names each missing permission, writes nothing, and resumes once it is granted', async () => {
    const { h } = await loaded();
    h.site.permissions = { TRANSITION_ISSUES: false, ADD_COMMENTS: false };
    expect((await drain(h)).at(-1)).toBe('failed');
    expect(h.site.issues.size).toBe(0);
    expect(await sampleStatus(h.deps)).toMatchObject({ state: 'failed', reason: 'missing_permission', detail: { permissions: ['transition', 'comment'] } });
    expect((await getSample(PROJECT, h.deps.sql))?.errorCode).toBe('forbidden:transition,comment');
    expect(failedLine(h)).toMatchObject({ code: 'forbidden', missing: ['transition', 'comment'] });
    const asked = h.site.transport.calls.find((c) => c.path.startsWith('/rest/api/3/mypermissions?'))?.path;
    expect(asked).toBe(`/rest/api/3/mypermissions?projectId=${PROJECT}&permissions=BROWSE_PROJECTS,CREATE_ISSUES,EDIT_ISSUES,TRANSITION_ISSUES,ADD_COMMENTS`);
    h.site.permissions = {};
    expect(await resumeSample(h.deps, ADMIN)).toMatchObject({ state: 'seeding' });
    expect((await drain(h)).at(-1)).toBe('ready');
  });

  it('a key missing from the answer is not a denial: the preflight never refuses a site on an answer it cannot read', async () => {
    const { h } = await loaded();
    h.site.failWhen = (q) => (q.path.startsWith('/rest/api/3/mypermissions?') ? response(200, { permissions: {} }) : null);
    expect((await drain(h)).at(-1)).toBe('ready');
  });

  it('a 429 on the preflight requeues after Retry-After instead of failing', async () => {
    const { h } = await loaded();
    let once = true;
    h.site.failWhen = (q) => (once && q.path.startsWith('/rest/api/3/mypermissions?') ? ((once = false), response(429, null, 9)) : null);
    h.pushes.length = 0;
    expect(await runSampleJob(h.deps, { body: { projectId: PROJECT } })).toBe('requeued');
    expect(h.pushes).toEqual([{ body: { projectId: PROJECT }, delay: 9 }]);
  });

  it('a 429 on the transitions read requeues, and the next round finishes', async () => {
    const { h } = await loaded();
    let once = true;
    h.site.failWhen = (q) => (once && q.method === 'GET' && q.path.endsWith('/transitions') ? ((once = false), response(429, null, 5)) : null);
    expect((await drain(h)).slice(0, 1)).toEqual(['requeued']);
    expect(await sampleStatus(h.deps)).toMatchObject({ state: 'ready' });
  });
});

describe('the Team PUT and a refused transition: named, with status and field keys, never Jira text', () => {
  // The recorded A5 400 (`A5.asApp.run3.json`): a field Jira can't set from that call, with its message.
  const refusal = (): ReturnType<typeof response> => response(400, structuredClone(recorded('A5.asApp.run3.json', 'POST', /transitions$/).body));
  const MESSAGE = /cannot be set|appropriate screen/;

  it('a 400 on the Team PUT is edit_refused (400), logged with the path template and the field key only', async () => {
    const { h } = await loaded();
    h.site.failWhen = (q) => (q.method === 'PUT' && /^\/rest\/api\/3\/issue\/\d+$/.test(q.path) ? refusal() : null);
    expect((await drain(h)).at(-1)).toBe('failed');
    expect(await sampleStatus(h.deps)).toMatchObject({ state: 'failed', reason: 'edit_refused', detail: { httpStatus: 400 } });
    expect(failedLine(h)).toMatchObject({ code: 'edit_refused', httpStatus: 400, jiraPath: '/rest/api/3/issue/{id}', errorKeys: ['customfield_10877'] });
    expect(h.logs.join('\n')).not.toMatch(MESSAGE);
    expect(h.logs.join('\n')).not.toMatch(/\/issue\/\d+/);
  });

  it('a 400 on a transition is transition_refused (400): the page can say "Jira refused a status change (400)"', async () => {
    const { h } = await loaded();
    h.site.failWhen = (q) => (q.method === 'POST' && q.path.endsWith('/transitions') ? refusal() : null);
    expect((await drain(h)).at(-1)).toBe('failed');
    expect(await sampleStatus(h.deps)).toMatchObject({ state: 'failed', reason: 'transition_refused', detail: { httpStatus: 400 } });
    expect((await getSample(PROJECT, h.deps.sql))?.errorCode).toBe('transition_refused:400');
    expect(failedLine(h)).toMatchObject({ code: 'transition_refused', httpStatus: 400, jiraPath: '/rest/api/3/issue/{id}/transitions' });
    expect(h.logs.join('\n')).not.toMatch(MESSAGE);
  });

  it('any other Jira error keeps its status for the page (jira_error:503)', async () => {
    const { h } = await loaded();
    h.site.failWhen = (q) => (q.method === 'POST' && q.path === '/rest/api/3/issue' ? response(503, { errorMessages: ['Service unavailable for acme.example'] }) : null);
    expect((await drain(h)).at(-1)).toBe('failed');
    expect(await sampleStatus(h.deps)).toMatchObject({ state: 'failed', reason: 'other', detail: { httpStatus: 503 } });
    expect(failedLine(h)).toMatchObject({ code: 'jira_error', httpStatus: 503, jiraPath: '/rest/api/3/issue' });
    expect(h.logs.join('\n')).not.toMatch(/acme/);
  });

  it('skips the Team PUT when the step keeps the team, but sets it when the team changes', async () => {
    const { h, schema } = await loaded();
    expect((await drain(h)).at(-1)).toBe('ready');
    for (const issue of h.site.issues.values()) {
      const spec = planCase((issue.properties['trodden.seed'] as { index: number }).index);
      const changes = (spec?.steps ?? []).slice(1).filter((s, k) => s.team !== spec?.steps[k]?.team).map((s) => `team:${schema.fields.team.options[s.team] ?? ''}`);
      expect(issue.log.filter((e) => e.startsWith('team:'))).toEqual(changes);
    }
  });
});

describe('workflow and scheme reuse: tagged and on the ensured statuses only (live failure on one-atlas-twia, 2026-12-22)', () => {
  const WF = 'Trodden sample workflow (TROD)';
  const SCHEME = 'Trodden sample workflow scheme (TROD)';
  const A = ['10459', '10460', '10461', '10462', '10463', '10464'];
  const NAMES = ['REQ IN', 'CHK-AMT', 'FIN APPR', 'LEGAL RVW', 'REFUND ISSUED', 'CASE CLOSED'];

  /**
   * The twia site: an earlier install's tagged workflow and scheme on statuses A (10459 … 10464, tagged,
   * named like the sample's), recorded nowhere in this install's SQL. Its transitions 11 … 61 go to A.
   */
  function leftoverSite(h: Harness): void {
    A.forEach((id, i) => h.site.statuses.set(id, { id, name: NAMES[i] ?? '', statusCategory: i === 5 ? 'DONE' : 'IN_PROGRESS', description: SAMPLE_TAG }));
    h.site.workflows.set('wf-leftover', { id: 'wf-leftover', name: WF, description: SAMPLE_TAG, statuses: [...A], transitions: new Map(A.map((to, i) => [String(11 + 10 * i), to])), initial: '10459', done: '10464' });
    h.site.schemes.set('10288', { id: '10288', name: SCHEME, description: SAMPLE_TAG, defaultWorkflow: WF, issueTypeMappings: {} });
  }

  it('Load reaches ready through a new workflow and scheme on the suffixed statuses; the leftover is untouched', async () => {
    const h = harness();
    leftoverSite(h);
    const { schema } = await loaded(h);
    const B = Object.values(schema.statusIds);
    expect(B.filter((id) => A.includes(id))).toEqual([]);
    expect(h.site.statuses.get(schema.statusIds.received)?.name).toBe('REQ IN (TROD)');
    expect(schema.workflowName).toBe(`${WF} 2`);
    const assigned = h.site.schemes.get(h.site.assigned.get(PROJECT) ?? '');
    expect(assigned).toMatchObject({ name: `${SCHEME} 2`, defaultWorkflow: `${WF} 2` });
    expect([...h.site.workflows.values()].find((w) => w.name === `${WF} 2`)?.statuses).toEqual(B);
    expect((await drain(h)).at(-1)).toBe('ready');
    expect([...h.site.issues.values()].filter((i) => i.resolved)).toHaveLength(50);
    expect(h.site.workflows.get('wf-leftover')).toMatchObject({ name: WF, statuses: A });
    expect(h.site.schemes.get('10288')).toMatchObject({ name: SCHEME, defaultWorkflow: WF });
    // Remove deletes this install's own workflow and scheme, never the leftover.
    await removeSample(h.deps, ADMIN);
    expect((await drain(h)).at(-1)).toBe('ready');
    expect([...h.site.workflows.keys()]).toEqual(['wf-leftover']);
    expect([...h.site.schemes.keys()]).toEqual(['10288']);
  });

  it('an untagged workflow of the sample name is never written or recorded; the sample uses "<name> 2"', async () => {
    const h = harness();
    h.site.workflows.set('wf-theirs', { id: 'wf-theirs', name: WF, description: 'Our own refund flow', statuses: ['10000'], transitions: new Map() });
    const { schema } = await loaded(h);
    expect(schema.workflowName).toBe(`${WF} 2`);
    expect(h.site.workflows.get('wf-theirs')).toMatchObject({ name: WF, description: 'Our own refund flow' });
    expect((await listObjects(PROJECT, h.deps.sql)).filter((o) => o.kind === 'workflow').map((o) => o.objectId)).not.toContain('wf-theirs');
    expect(h.logs.join('\n')).not.toMatch(/Our own refund flow/);
  });
});

describe('Remove deletes the workflow and scheme it recorded, tagged only, after the project', () => {
  it('deletes both in order; a forged record of an untagged one is skipped; "in use" (400) is kept and logged', async () => {
    const { h } = await loaded();
    await drain(h);
    h.site.workflows.set('wf-theirs', { id: 'wf-theirs', name: 'Their workflow', description: 'theirs', statuses: [], transitions: new Map() });
    await recordObject(PROJECT, 'workflow', 'wf-theirs', h.deps.now(), h.deps.sql);
    let inUse = true;
    h.site.failWhen = (q) => (inUse && q.method === 'DELETE' && /^\/rest\/api\/3\/workflowscheme\/\d+$/.test(q.path) ? ((inUse = false), response(400, { errorMessages: ['in use'] })) : null);
    await removeSample(h.deps, ADMIN);
    expect((await drain(h)).at(-1)).toBe('ready');
    const kinds = h.site.deleted.map((p) => /^\/rest\/api\/3\/(\w+)/.exec(p)?.[1]);
    expect(kinds.indexOf('project')).toBeLessThan(kinds.indexOf('workflow'));
    expect(h.site.deleted).not.toContain('/rest/api/3/workflow/wf-theirs');
    expect(h.site.workflows.has('wf-theirs')).toBe(true);
    expect([...h.site.workflows.keys()]).toEqual(['wf-theirs']);
    const lines = h.logs.map((l) => JSON.parse(l) as Record<string, unknown>);
    expect(lines.some((l) => l.event === 'sample_remove_kept' && l.kind === 'workflowscheme')).toBe(true);
    // Not a sample-named workflow: not found among the tagged ones, so it is left alone and logged.
    expect(lines.some((l) => l.event === 'sample_remove_unconfirmed' && l.objectId === 'wf-theirs')).toBe(true);
  });
});

describe('preflight log line', () => {
  it('logs sample_preflight with outcome ok when it passes, and the missing slugs when not', async () => {
    const { h } = await loaded();
    await drain(h);
    expect(h.logs.some((l) => l.includes('"event":"sample_preflight"') && l.includes('"outcome":"ok"'))).toBe(true);
    const other = await loaded(harness());
    other.h.site.permissions = { EDIT_ISSUES: false };
    await drain(other.h);
    expect(other.h.logs.some((l) => l.includes('"event":"sample_preflight"') && l.includes('"outcome":"missing"') && l.includes('"missing":["edit"]'))).toBe(true);
  });
});

describe('a step Jira does not let through right after the schema is created is retried with a backoff', () => {
  /** The recorded A5 transitions page with an empty list (what a not-yet-usable workflow answers). */
  const emptyList = (): ReturnType<typeof response> => {
    const r = recorded('A5.asApp.run3.json', 'GET', /transitions$/);
    return response(200, { ...(r.body as object), transitions: [] });
  };
  const retryLines = (h: Harness): Record<string, unknown>[] => h.logs.map((l) => JSON.parse(l) as Record<string, unknown>).filter((l) => l.event === 'sample_seed_step_retry');

  it('an empty transitions list for 2 reads, then the full list: requeued after 15 s, then ready', async () => {
    const { h, schema } = await loaded();
    let reads = 0;
    h.site.failWhen = (q) => (q.method === 'GET' && q.path.endsWith('/transitions') && ++reads <= 2 ? emptyList() : null);
    const delays: (number | undefined)[] = [];
    const results: string[] = [];
    for (let i = 0; i < 50 && h.pushes.length > 0; i++) {
      const next = h.pushes.shift();
      if (next === undefined) break;
      results.push(await runSampleJob(h.deps, { body: { ...next.body } }));
      delays.push(h.pushes.at(-1)?.delay);
    }
    expect(results[0]).toBe('requeued');
    expect(delays[0]).toBe(15);
    expect(results.at(-1)).toBe('ready');
    expect([...h.site.issues.values()].filter((i) => i.resolved)).toHaveLength(50);
    // Both empty reads were in the first round (the cached read and its one retry), so one step retry.
    expect(retryLines(h)).toHaveLength(1);
    expect(retryLines(h)[0]).toMatchObject({ code: 'no_transition', attempt: 1, delaySec: 15, projectId: PROJECT });
    expect(Object.values(schema.statusIds)).toContain(retryLines(h)[0]?.statusId);
    expect((await getSample(PROJECT, h.deps.sql))?.errorCode).toBeNull();
  });

  it('a transitions list that is always empty fails with no_transition after 3 retries at 15, 30 and 60 s', async () => {
    const { h } = await loaded();
    h.site.failWhen = (q) => (q.method === 'GET' && q.path.endsWith('/transitions') ? emptyList() : null);
    const delays: (number | undefined)[] = [];
    for (let i = 0; i < 10 && h.pushes.length > 0; i++) {
      const next = h.pushes.shift();
      if (next === undefined) break;
      delays.push(next.delay);
      await runSampleJob(h.deps, { body: { ...next.body } });
    }
    expect(delays).toEqual([undefined, 15, 30, 60]);
    expect(retryLines(h).map((l) => l.attempt)).toEqual([1, 2, 3]);
    expect(await sampleStatus(h.deps)).toMatchObject({ state: 'failed', reason: 'no_transition' });
    expect(failedLine(h)).toMatchObject({ code: 'no_transition', attempt: 3 });
    // Resume starts the count again.
    h.site.failWhen = null;
    await resumeSample(h.deps, ADMIN);
    expect((await drain(h)).at(-1)).toBe('ready');
  });

  it('a 400 on the transition POST twice, then accepted: retried, then ready; a 409 is not retried', async () => {
    const { h } = await loaded();
    let refusals = 0;
    h.site.failWhen = (q) => (q.method === 'POST' && q.path.endsWith('/transitions') && ++refusals <= 2 ? response(400, { errorMessages: ['x'], errors: {} }) : null);
    expect((await drain(h)).at(-1)).toBe('ready');
    expect(retryLines(h).map((l) => [l.code, l.httpStatus, l.attempt])).toEqual([['transition_refused', 400, 1]]);
    const other = await loaded(harness());
    other.h.site.failWhen = (q) => (q.method === 'POST' && q.path.endsWith('/transitions') ? response(409, null) : null);
    expect((await drain(other.h)).at(-1)).toBe('failed');
    expect(retryLines(other.h)).toEqual([]);
    expect(await sampleStatus(other.h.deps)).toMatchObject({ reason: 'transition_refused', detail: { httpStatus: 409 } });
  });
});
