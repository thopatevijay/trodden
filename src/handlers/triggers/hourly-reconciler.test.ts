import { describe, expect, it, vi } from 'vitest';
import { fixture, replay as replayJira, TRODJR, TRODJR_PROJECT, TRODJR_TASK, type Recorded } from '../../adapters/jira/replay';
import { insertCheck } from '../../adapters/sql/checks';
import { sqliteDb } from '../../adapters/sql/sqlite.testkit';
import { approveVersion } from '../../adapters/sql/versions';
import type { ProcedureId } from '../../domain/ids';
import type { VersionSteps } from '../../domain/procedure/version';
import { CONFORMANCE_QUEUE, pushChecks } from '../consumers/conformance-check';
import { conformanceSweep, runReconciler, SWEEPS, twgSweep, type ReconcilerDeps, type Sweep } from './hourly-reconciler';
import { pushPublications, resolveAudience, TWG_QUEUE } from '../consumers/twg-publish';
import { encodeStatus, type TwgStatus } from '../../domain/delivery/status';
import { parseProjectId } from '../../domain/ids';
import schemeRecording from '../../../fixtures/sample-schema/BL01-admin-role-before.json';

const queue = vi.hoisted(() => ({ pushes: [] as { key: string; events: unknown }[] }));
vi.mock('@forge/events', () => ({
  Queue: class {
    constructor(private readonly params: { key: string }) {}
    push(events: unknown) {
      queue.pushes.push({ key: this.params.key, events });
      return Promise.resolve({ jobId: 'job' });
    }
  },
}));
vi.mock('@forge/api', () => ({ default: {}, assumeTrustedRoute: (p: string) => p }));
vi.mock('@forge/sql', () => ({ sql: {}, migrationRunner: {} }));
vi.mock('@forge/kvs', () => ({ kvs: {} }));

/** The recorded TRODJR search (`P1-search-max100.json`): 60 Tasks resolved on 2026-12-12. */
const RECORDED = (fixture('P1-search-max100.json').body as { issues: { id: string; fields: { resolutiondate: string } }[] }).issues;
const STEPS = { schema: 1, runId: 'run-trodjr', N: 60, steps: [], branches: [], rejected: [] } as unknown as VersionSteps;

async function setup(approvedAt = Date.UTC(2026, 11, 1)) {
  const sql = sqliteDb();
  const client = { driver: sql.driver };
  const procedureId = 'proc-trodjr' as ProcedureId;
  sql.db.exec(`INSERT INTO work_procedure (id, project_id, issue_type_id, owner_account_id, created_by, created_at) VALUES ('${procedureId}', '${TRODJR_PROJECT}', '${TRODJR_TASK}', 'acc-02', 'acc-01', 1)`);
  await approveVersion({ procedureId, baseN: 0, steps: STEPS, approvedBy: 'acc-02', approvedAt }, client);
  const jira = replayJira(...TRODJR);
  const pushed: string[][] = [];
  const logs: Record<string, unknown>[] = [];
  const published: string[][] = [];
  const deps: ReconcilerDeps = { jira, client, push: (ids) => Promise.resolve(void pushed.push([...ids])), pushPublications: (ids) => Promise.resolve(void published.push([...ids])), now: () => 0, log: (l) => void logs.push(l) };
  const check = (issueId: string, resolvedAt: number, versionN = 1) =>
    insertCheck({ issueId, resolvedAt, versionN, procedureId, verdict: 'conforming', detail: { deviations: [], unknownActivities: [] }, createdAt: 1 }, client);
  return { sql, client, procedureId, deps, pushed, published, logs, jira, check };
}

describe('hourly reconciler: conformance sweep on the recorded TRODJR search', () => {
  it('enqueues only issue IDs resolved since approval that have no check for the current version', async () => {
    const { deps, pushed, jira, check } = await setup();
    const [a, b, c] = RECORDED;
    if (a === undefined || b === undefined || c === undefined) throw new Error('recording too short');
    await check(a.id, Date.parse(a.fields.resolutiondate)); // checked: skipped
    await check(b.id, Date.parse(b.fields.resolutiondate), 2); // a check for another version does not count
    await check(c.id, Date.parse(c.fields.resolutiondate) - 1); // an earlier resolution: re-resolved since, still due
    await runReconciler(deps);
    const all = pushed.flat();
    expect(all).toHaveLength(59);
    expect(all).not.toContain(a.id);
    expect(all).toContain(b.id);
    expect(all).toContain(c.id);
    expect(new Set(all).size).toBe(59);
    const search = jira.calls.find((r) => r.path === '/rest/api/3/search/jql');
    expect(search?.body).toMatchObject({ jql: 'project = 10214 AND issuetype = 10002 AND resolved >= "2026/11/30 00:00" ORDER BY resolved DESC', fields: ['resolutiondate'] });
  });

  it('a second hour after every check is written enqueues nothing', async () => {
    const { deps, pushed, check, logs } = await setup();
    for (const i of RECORDED) await check(i.id, Date.parse(i.fields.resolutiondate));
    await runReconciler(deps);
    expect(pushed).toEqual([]);
    // M3-11: the pass's Jira calls are metered under the pass's correlation ID, the same as its reconcile line.
    const done = logs.find((l) => l.event === 'reconcile');
    const calls = logs.filter((l) => l.event === 'jira_call');
    expect(done?.runId).toMatch(/^rec-/);
    expect(calls.map((l) => [l.flow, l.endpoint, l.runId, l.objects])).toEqual([['reconciler', 'search', done?.runId, RECORDED.length]]);
  });

  it('issues resolved before approved_at are never enqueued, even inside the JQL margin', async () => {
    const latest = Math.max(...RECORDED.map((i) => Date.parse(i.fields.resolutiondate)));
    const { deps, pushed } = await setup(latest);
    await runReconciler(deps);
    expect(pushed.flat()).toHaveLength(RECORDED.filter((i) => Date.parse(i.fields.resolutiondate) >= latest).length);
  });

  it('a retired procedure is not swept; a 429 ends the sweep without throwing', async () => {
    const retired = await setup();
    retired.sql.db.exec(`UPDATE work_procedure SET retired_at = ${Date.UTC(2026, 11, 2)}`);
    await runReconciler(retired.deps);
    expect(retired.pushed).toEqual([]);
    expect(retired.jira.calls).toEqual([]);
    const limited = await setup();
    const rateLimited: Recorded = { status: 429, body: {}, headers: { 'retry-after': '30' } };
    await runReconciler({ ...limited.deps, jira: replayJira(() => rateLimited) });
    expect(limited.pushed).toEqual([]);
    expect(limited.logs).toContainEqual(expect.objectContaining({ event: 'reconcile', sweep: 'conformance', outcome: 'rate_limited' }));
    expect(limited.logs).toContainEqual(expect.objectContaining({ event: 'reconcile', sweep: 'conformance', outcome: 'done', enqueued: 0, done: false }));
  });
});

describe('queue messages', () => {
  it('pushChecks sends { issueId } bodies only, to the conformance queue, at most 50 per push', async () => {
    queue.pushes.length = 0;
    const { deps } = await setup();
    await runReconciler({ ...deps, push: (ids) => pushChecks(ids) });
    expect(queue.pushes.map((p) => p.key)).toEqual([CONFORMANCE_QUEUE, CONFORMANCE_QUEUE]);
    const events = queue.pushes.flatMap((p) => p.events as { body: Record<string, unknown> }[]);
    expect(queue.pushes.map((p) => (p.events as unknown[]).length)).toEqual([50, 10]);
    for (const e of events) {
      expect(Object.keys(e)).toEqual(['body']);
      expect(Object.keys(e.body)).toEqual(['issueId']);
      expect(e.body.issueId).toMatch(/^\d+$/);
    }
  });
});

describe('sweeps extension point', () => {
  it('runs every sweep in order; one failing sweep does not stop the next', async () => {
    expect(SWEEPS).toEqual([conformanceSweep, twgSweep]);
    const { deps, logs } = await setup();
    const ran: string[] = [];
    const failing: Sweep = { name: 'broken', run: () => Promise.reject(new Error('boom')) };
    const extra: Sweep = { name: 'teamwork-graph', run: () => Promise.resolve(void ran.push('twg')).then(() => ({ published: 0 })) };
    await runReconciler(deps, [failing, extra]);
    expect(ran).toEqual(['twg']);
    expect(logs.map((l) => [l.sweep, l.outcome])).toEqual([['broken', 'failed'], ['teamwork-graph', 'done']]);
  });
});

describe('Teamwork Graph sweep (M3-06): latest versions not done, plus published ones whose audience changed', () => {
  /** The recorded sample scheme and project, the derived BROWSE-user list (fixtures/jira/M3-06-*). */
  const SCHEME = schemeRecording.calls.find((c) => c.path.includes('/permissionscheme'))?.body;
  const audienceJira = () =>
    replayJira(
      (r) => (r.path === `/rest/api/3/project/${TRODJR_PROJECT}/permissionscheme?expand=permissions` ? ({ status: 200, body: SCHEME } satisfies Recorded) : null),
      (r) => (r.path === `/rest/api/3/project/${TRODJR_PROJECT}/issuesecuritylevelscheme` ? 'M3-06-issuesecuritylevelscheme-none.json' : null),
      (r) => (r.path === `/rest/api/3/project/${TRODJR_PROJECT}` ? 'P7-project-without-browse-as-site-admin.json' : null),
      (r) => (r.path.startsWith('/rest/api/3/user/permission/search?') ? 'M3-06-user-permission-search.json' : null),
    );

  async function world() {
    const t = await setup(); // proc-trodjr: v1, pending
    const projectId = parseProjectId(TRODJR_PROJECT);
    if (projectId === null) throw new Error('id');
    const { key } = await resolveAudience(audienceJira(), projectId);
    const add = async (id: string, typeId: string, versions: TwgStatus[], retiredAt: number | null = null) => {
      t.sql.db.exec(`INSERT INTO work_procedure (id, project_id, issue_type_id, owner_account_id, created_by, created_at, retired_at) VALUES ('${id}', '${TRODJR_PROJECT}', '${typeId}', 'acc-02', 'acc-01', 1, ${retiredAt ?? 'NULL'})`);
      for (const [i, st] of versions.entries()) {
        await approveVersion({ procedureId: id as ProcedureId, baseN: i, steps: STEPS, approvedBy: 'acc-02', approvedAt: Date.UTC(2026, 11, 1 + i) }, t.client, () => `${id}-v${i + 1}`);
        const c = encodeStatus(st);
        t.sql.db.prepare('UPDATE version SET twg_status = ?, twg_reason = ? WHERE id = ?').run(c.status, c.reason, `${id}-v${i + 1}`);
      }
    };
    await add('p-same', '20001', [{ kind: 'done', key }]);
    await add('p-changed', '20002', [{ kind: 'done', key: '0000000000000000' }]);
    await add('p-superseded', '20003', [{ kind: 'pending' }, { kind: 'done', key }]);
    await add('p-notconn', '20004', [{ kind: 'not_connected' }]);
    await add('p-failed', '20005', [{ kind: 'failed', code: 'twg_503' }]);
    await add('p-unpub', '20006', [{ kind: 'unpublishable', reason: 'anyone', key: 'stale-key' }]);
    await add('p-retired', '20007', [{ kind: 'pending' }], Date.UTC(2026, 11, 9));
    return { ...t, deps: { ...t.deps, jira: audienceJira() } };
  }

  it('re-enqueues only latest versions not done, and done ones whose BROWSE audience changed', async () => {
    const t = await world();
    await twgSweep.run(t.deps, Number.MAX_SAFE_INTEGER);
    expect(t.published).toHaveLength(1);
    expect([...(t.published[0] ?? [])].sort()).toEqual(['p-changed-v1', 'p-failed-v1', 'p-notconn-v1', 'p-unpub-v1', expect.stringMatching(/^ver-|^[0-9a-f-]{36}$/)].sort());
    const all = t.published.flat();
    expect(all).not.toContain('p-same-v1');
    expect(all).not.toContain('p-superseded-v1'); // not the latest
    expect(all).not.toContain('p-superseded-v2'); // latest, done, audience unchanged
    expect(all).not.toContain('p-retired-v1');
  });

  it('an hour after everything is published with an unchanged audience enqueues nothing', async () => {
    const t = await world();
    const [same] = t.sql.all<{ twg_reason: string }>("SELECT twg_reason FROM version WHERE id = 'p-same-v1'");
    t.sql.db.prepare("UPDATE version SET twg_status = 'done', twg_reason = ?").run(same?.twg_reason ?? '');
    await twgSweep.run(t.deps, Number.MAX_SAFE_INTEGER);
    expect(t.published).toEqual([]);
  });

  it('messages are { versionId } only, on the twg-publish queue', async () => {
    queue.pushes.length = 0;
    const t = await world();
    await twgSweep.run({ ...t.deps, pushPublications: (ids) => pushPublications(ids) }, Number.MAX_SAFE_INTEGER);
    expect(queue.pushes.map((p) => p.key)).toEqual([TWG_QUEUE]);
    for (const e of queue.pushes.flatMap((p) => p.events as { body: Record<string, unknown> }[])) {
      expect(Object.keys(e)).toEqual(['body']);
      expect(Object.keys(e.body)).toEqual(['versionId']);
    }
  });

  it('a Jira 429 while re-listing ends the re-listing; unpublished versions are still enqueued', async () => {
    const t = await world();
    const limited: Recorded = { status: 429, body: {}, headers: { 'retry-after': '30' } };
    await twgSweep.run({ ...t.deps, jira: replayJira(() => limited) }, Number.MAX_SAFE_INTEGER);
    expect(t.published.flat()).toEqual(expect.arrayContaining(['p-failed-v1', 'p-notconn-v1']));
    expect(t.logs).toContainEqual(expect.objectContaining({ sweep: 'teamwork-graph', outcome: 'rate_limited' }));
  });
});
