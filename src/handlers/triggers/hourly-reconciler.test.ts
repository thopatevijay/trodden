import { describe, expect, it, vi } from 'vitest';
import { fixture, replay as replayJira, TRODJR, TRODJR_PROJECT, TRODJR_TASK, type Recorded, type Route } from '../../adapters/jira/replay';
import { watermarkKey } from '../../adapters/kvs/watermark';
import type { KeyValueStore } from '../../adapters/kvs/store';
import { INDEX_LAG_MS, PIN_MAX_MS } from '../../domain/conformance/watermark';
import { insertCheck } from '../../adapters/sql/checks';
import { sqliteDb } from '../../adapters/sql/sqlite.testkit';
import { approveVersion } from '../../adapters/sql/versions';
import type { ProcedureId } from '../../domain/ids';
import type { VersionSteps } from '../../domain/procedure/version';
import { CONFORMANCE_QUEUE, pushChecks } from '../consumers/conformance-check';
import { conformanceSweep, runReconciler, SWEEPS, twgSweep, type ReconcilerDeps, type Sweep } from './hourly-reconciler';
import { pushPublications, resolveAudience, TWG_QUEUE } from '../consumers/twg-publish';
import { encodeStatus, type TwgStatus } from '../../domain/delivery/status';
import { RELIST_BACKSTOP_MS } from '../../domain/delivery/access-signal';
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
const at = (i: { fields: { resolutiondate: string } }) => Date.parse(i.fields.resolutiondate);
/** The recorded 60, oldest first. */
const ASC = [...RECORDED].sort((a, b) => at(a) - at(b));
const LAST = at(ASC[ASC.length - 1] as (typeof ASC)[number]);
/** A pass time: three days after the recorded resolutions. */
const NOW = Date.UTC(2026, 11, 15, 12, 0);

/**
 * The recorded search answering the reconciler's window JQL as Jira would: `resolved >= "-<m>m"` relative to
 * `now`, oldest first. The issue objects are the recorded ones; only the selection follows the query.
 */
const windowed = (now: number): Route => (req) => {
  if (req.path !== '/rest/api/3/search/jql') return null;
  const raw = (req.body as { jql?: unknown } | undefined)?.jql;
  const jql = typeof raw === 'string' ? raw : '';
  const minutes = Number(/resolved >= "-(\d+)m" ORDER BY resolved ASC$/.exec(jql)?.[1] ?? NaN);
  if (!Number.isFinite(minutes)) return null;
  const rec = fixture('P1-search-max100.json');
  return { ...rec, body: { ...(rec.body as object), issues: ASC.filter((i) => at(i) >= now - minutes * 60_000), isLast: true } };
};

async function setup(approvedAt = Date.UTC(2026, 11, 1), now = NOW) {
  const sql = sqliteDb();
  const client = { driver: sql.driver };
  const procedureId = 'proc-trodjr' as ProcedureId;
  sql.db.exec(`INSERT INTO work_procedure (id, project_id, issue_type_id, owner_account_id, created_by, created_at) VALUES ('${procedureId}', '${TRODJR_PROJECT}', '${TRODJR_TASK}', 'acc-02', 'acc-01', 1)`);
  await approveVersion({ procedureId, baseN: 0, steps: STEPS, approvedBy: 'acc-02', approvedAt }, client);
  const jira = replayJira(windowed(now), ...TRODJR);
  const pushed: string[][] = [];
  const logs: Record<string, unknown>[] = [];
  const published: string[][] = [];
  const kv = new Map<string, unknown>();
  const store = { get: <T>(k: string) => Promise.resolve(kv.get(k) as T | undefined), set: (k: string, v: unknown) => Promise.resolve(void kv.set(k, v)) };
  const deps: ReconcilerDeps = { jira, client, store, push: (ids) => Promise.resolve(void pushed.push([...ids])), pushPublications: (ids) => Promise.resolve(void published.push([...ids])), now: () => now, log: (l) => void logs.push(l) };
  const check = (issueId: string, resolvedAt: number, versionN = 1) =>
    insertCheck({ issueId, resolvedAt, versionN, procedureId, verdict: 'conforming', detail: { deviations: [], unknownActivities: [] }, createdAt: 1 }, client);
  const watermark = () => (kv.get(watermarkKey(procedureId, 1)) as { at: number } | undefined)?.at;
  return { sql, client, procedureId, deps, pushed, published, logs, jira, check, kv, watermark };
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
    // No watermark yet: from approval (2026-12-01 00:00 UTC), as relative minutes to the pass at NOW, oldest first.
    expect(search?.body).toMatchObject({ jql: 'project = 10214 AND issuetype = 10002 AND resolved >= "-20881m" ORDER BY resolved ASC', fields: ['resolutiondate'] });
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
    const latest = LAST;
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
    expect(limited.watermark()).toBeUndefined(); // a failed pass never advances the watermark
    expect(limited.logs).toContainEqual(expect.objectContaining({ event: 'reconcile', sweep: 'conformance', outcome: 'rate_limited' }));
    expect(limited.logs).toContainEqual(expect.objectContaining({ event: 'reconcile', sweep: 'conformance', outcome: 'done', enqueued: 0, done: false }));
  });
});

describe('hourly reconciler: watermark (ADR-0020 design response to M3-11, BL-01 7723258325)', () => {
  type Call = { endpoint: string; objects: number; points: number; pointsAuthors: number };
  const jiraCalls = (logs: Record<string, unknown>[]) => logs.filter((l) => l.event === 'jira_call') as unknown as Call[];
  const points = (calls: Call[]) => calls.reduce((n, c) => n + c.points, 0);
  const checkAll = async (check: (id: string, at: number) => Promise<unknown>, issues = ASC) => {
    for (const i of issues) await check(i.id, at(i));
  };

  it('first pass after the change reads from approval (1 call, 61 points), then stores the pass start minus the index lag', async () => {
    const { deps, logs, check, watermark } = await setup();
    await checkAll(check);
    await runReconciler(deps);
    expect(jiraCalls(logs).map((c) => [c.endpoint, c.objects, c.points])).toEqual([['search', 60, 61]]);
    expect(watermark()).toBe(NOW - INDEX_LAG_MS);
  });

  it('a pass with 0 new resolutions since the watermark: 1 call, 0 objects, 1 point (measured before: 557 for 3 procedures)', async () => {
    const { deps, logs, kv, procedureId, pushed, watermark } = await setup();
    kv.set(watermarkKey(procedureId, 1), { at: NOW - 60 * 60_000 - INDEX_LAG_MS });
    await runReconciler(deps);
    const calls = jiraCalls(logs);
    expect(calls.map((c) => [c.endpoint, c.objects, c.points, c.pointsAuthors])).toEqual([['search', 0, 1, 1]]);
    expect(points(calls)).toBe(1);
    expect(pushed).toEqual([]);
    expect(watermark()).toBe(NOW - INDEX_LAG_MS);
    expect(logs.find((l) => l.event === 'reconcile')).toMatchObject({ sweep: 'conformance', enqueued: 0, abandoned: 0, jiraCalls: 1 });
  });

  it('20 resolved since the watermark, their checks missing: 1 call, only the window is read, all 20 enqueued', async () => {
    const now = LAST + 60_000;
    const { deps, logs, kv, procedureId, pushed, check, watermark } = await setup(undefined, now);
    const since = at(ASC[ASC.length - 20] as (typeof ASC)[number]);
    await checkAll(check, ASC.slice(0, ASC.length - 20));
    kv.set(watermarkKey(procedureId, 1), { at: since });
    await runReconciler(deps);
    const [search] = jiraCalls(logs);
    // The window is relative minutes plus one, so Jira returns a little before `since`; the cut is client-side.
    const returned = ASC.filter((i) => at(i) >= now - (Math.ceil((now - since) / 60_000) + 1) * 60_000).length;
    expect(search).toMatchObject({ endpoint: 'search', objects: returned, points: returned + 1 });
    expect(returned).toBeLessThan(RECORDED.length);
    expect(pushed.flat()).toEqual(ASC.slice(-20).map((i) => i.id));
    // Never past the oldest unchecked resolution (here the index lag reaches further back still).
    expect(watermark()).toBe(Math.min(since, now - INDEX_LAG_MS));
  });

  it('downtime: a failed pass keeps the watermark, so the next pass reads the whole gap and loses no missing check', async () => {
    const now = LAST + 60_000;
    const { deps, kv, procedureId, pushed, watermark } = await setup(undefined, now);
    const before = at(ASC[0] as (typeof ASC)[number]) - 1;
    kv.set(watermarkKey(procedureId, 1), { at: before });
    await runReconciler({ ...deps, push: () => Promise.reject(new Error('queue down')) });
    expect(watermark()).toBe(before);
    await runReconciler(deps);
    expect(new Set(pushed.flat()).size).toBe(60);
  });

  it('an unchecked resolution pins the watermark for 24 h; after that it is abandoned (still enqueued) and the window moves on', async () => {
    const stuck = ASC[10] as (typeof ASC)[number];
    const rest = ASC.filter((i) => i !== stuck);
    const young = await setup(undefined, at(stuck) + PIN_MAX_MS - 60_000);
    await checkAll(young.check, rest);
    await runReconciler(young.deps);
    expect(young.pushed.flat()).toEqual([stuck.id]);
    expect(young.watermark()).toBe(at(stuck));
    const old = await setup(undefined, at(stuck) + PIN_MAX_MS + 60_000);
    await checkAll(old.check, rest);
    old.kv.set(watermarkKey(old.procedureId, 1), { at: at(stuck) });
    await runReconciler(old.deps);
    expect(old.pushed.flat()).toEqual([stuck.id]);
    expect(old.watermark()).toBe(at(stuck) + PIN_MAX_MS + 60_000 - INDEX_LAG_MS);
    expect(old.logs.find((l) => l.event === 'reconcile')).toMatchObject({ abandoned: 1 });
  });

  it('a new version has no watermark: its first pass reads from its own approval', async () => {
    const { deps, kv, procedureId, jira } = await setup();
    kv.set(watermarkKey(procedureId, 0), { at: NOW });
    await runReconciler(deps);
    expect((jira.calls[0]?.body as { jql: string }).jql).toContain('"-20881m"');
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
  /** Role actors and application roles as recorded on TROD, 2026-12-17 (fixtures/jira/M4-11-*). */
  const ROLES: Record<string, string> = { '10002': 'M4-11-role-administrators.json', '10003': 'M4-11-role-addons.json', '10186': 'M4-11-role-member.json' };
  const roleRoute: Route = (r) => ROLES[new RegExp(`^/rest/api/3/project/${TRODJR_PROJECT}/role/(\\d+)$`).exec(r.path)?.[1] ?? ''] ?? null;
  const appRoute: Route = (r) => (r.path === '/rest/api/3/applicationrole' ? 'M4-11-applicationrole.json' : null);
  const audienceJira = (...overrides: Route[]) =>
    replayJira(
      ...overrides,
      roleRoute,
      appRoute,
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

describe('Teamwork Graph sweep: re-list only on an access change (ADR-0034)', () => {
  const SCHEME = schemeRecording.calls.find((c) => c.path.includes('/permissionscheme'))?.body as { permissions: unknown[] };
  const ROLES: Record<string, string> = { '10002': 'M4-11-role-administrators.json', '10003': 'M4-11-role-addons.json', '10186': 'M4-11-role-member.json' };
  const USERS = fixture('M3-06-user-permission-search.json');
  const base: Route[] = [
    (r) => ROLES[new RegExp(`^/rest/api/3/project/${TRODJR_PROJECT}/role/(\\d+)$`).exec(r.path)?.[1] ?? ''] ?? null,
    (r) => (r.path === '/rest/api/3/applicationrole' ? 'M4-11-applicationrole.json' : null),
    (r) => (r.path === `/rest/api/3/project/${TRODJR_PROJECT}/permissionscheme?expand=permissions` ? { status: 200, body: SCHEME } : null),
    (r) => (r.path === `/rest/api/3/project/${TRODJR_PROJECT}/issuesecuritylevelscheme` ? 'M3-06-issuesecuritylevelscheme-none.json' : null),
    (r) => (r.path === `/rest/api/3/project/${TRODJR_PROJECT}` ? 'P7-project-without-browse-as-site-admin.json' : null),
    (r) => (r.path.startsWith('/rest/api/3/user/permission/search?') ? USERS : null),
  ];
  const jiraWith = (...overrides: Route[]) => replayJira(...overrides, ...base);
  const userSearches = (j: { calls: { path: string }[] }) => j.calls.filter((c) => c.path.includes('/user/permission/search')).length;
  const schemeWith = (...extra: unknown[]): Route => (r) => (r.path.endsWith('/permissionscheme?expand=permissions') ? { status: 200, body: { ...SCHEME, permissions: [...SCHEME.permissions, ...extra] } } : null);

  /** Two published procedures on TRODJR whose stored audience is the recorded one, plus one pending. */
  async function published(routes: Route[] = []) {
    const t = await setup(); // proc-trodjr v1 pending: always enqueued, never signalled
    const projectId = parseProjectId(TRODJR_PROJECT);
    if (projectId === null) throw new Error('id');
    const { key } = await resolveAudience(jiraWith(...routes), projectId);
    for (const [id, typeId] of [['p-a', '20001'], ['p-b', '20002']] as const) {
      t.sql.db.exec(`INSERT INTO work_procedure (id, project_id, issue_type_id, owner_account_id, created_by, created_at) VALUES ('${id}', '${TRODJR_PROJECT}', '${typeId}', 'acc-02', 'acc-01', 1)`);
      await approveVersion({ procedureId: id as ProcedureId, baseN: 0, steps: STEPS, approvedBy: 'acc-02', approvedAt: Date.UTC(2026, 11, 1) }, t.client, () => `${id}-v1`);
      const c = encodeStatus({ kind: 'done', key });
      t.sql.db.prepare('UPDATE version SET twg_status = ?, twg_reason = ? WHERE id = ?').run(c.status, c.reason, `${id}-v1`);
    }
    const pass = async (jira = jiraWith(...routes), over: Partial<ReconcilerDeps> = {}) => {
      t.published.length = 0;
      const counts = await twgSweep.run({ ...t.deps, jira, ...over }, Number.MAX_SAFE_INTEGER);
      return { counts, jira, enqueued: t.published.flat().filter((v) => v.startsWith('p-')).sort() };
    };
    return { ...t, pass };
  }

  it('no change: the first pass re-lists once to store the signal; the next two make no user/permission/search call', async () => {
    const t = await published();
    const first = await pass1(t);
    expect(userSearches(first.jira)).toBe(2);
    expect(first.enqueued).toEqual([]); // the audience equals the published one
    for (let i = 0; i < 2; i++) {
      const again = await t.pass();
      expect(userSearches(again.jira)).toBe(0);
      expect(again.jira.calls.some((c) => c.path === `/rest/api/3/project/${TRODJR_PROJECT}`)).toBe(false);
      expect(again.counts).toMatchObject({ signalled: 2, skipped: 2, relisted: 0, enqueued: 1 }); // the pending v1 only
      expect(again.enqueued).toEqual([]);
    }
  });

  it('a BROWSE grant change re-lists and republishes', async () => {
    const t = await published();
    await pass1(t);
    const after = await t.pass(jiraWith(schemeWith({ id: 99, permission: 'BROWSE_PROJECTS', holder: { type: 'anyone' } })));
    expect(after.counts).toMatchObject({ relisted: 2, skipped: 0 });
    expect(after.enqueued).toEqual(['p-a-v1', 'p-b-v1']); // the audience is now "unpublishable: anyone"
  });

  it('a role actor change re-lists and republishes with the new account', async () => {
    const t = await published();
    await pass1(t);
    // Derived from the live change (ADR-0034 evidence): one account added to role 10186, and the user search lists it.
    const role: Route = (r) => (r.path.endsWith('/role/10186') ? { status: 200, body: { name: 'atlassian-member-role', id: 10186, actors: [{ id: 1, type: 'atlassian-user-role-actor', actorUser: { accountId: 'acc-40' } }] } } : null);
    const users: Route = (r) => (r.path.startsWith('/rest/api/3/user/permission/search?') ? { status: 200, body: [...(USERS.body as unknown[]), { accountId: 'acc-40', accountType: 'atlassian', active: true }] } : null);
    const after = await t.pass(jiraWith(role, users));
    expect(userSearches(after.jira)).toBe(2);
    expect(after.enqueued).toEqual(['p-a-v1', 'p-b-v1']);
  });

  it('a group member total change re-lists; the same total skips', async () => {
    const group = schemeWith({ id: 98, permission: 'BROWSE_PROJECTS', holder: { type: 'group', parameter: 'site-admins', value: 'grp-04' } });
    const total = (n: number): Route => (r) => (r.path.startsWith('/rest/api/3/group/member?groupId=grp-04') ? { ...fixture('M4-11-group-member-total.json'), body: { ...(fixture('M4-11-group-member-total.json').body as object), total: n } } : null);
    const t = await published([group, total(11)]);
    await pass1(t, jiraWith(group, total(11)));
    expect((await t.pass(jiraWith(group, total(11)))).counts).toMatchObject({ skipped: 2 });
    expect((await t.pass(jiraWith(group, total(12)))).counts).toMatchObject({ relisted: 2 });
  });

  it('the 24 h backstop re-lists an unchanged signal; nothing is republished', async () => {
    const t = await published();
    await pass1(t);
    expect((await t.pass(jiraWith(), { now: () => NOW + RELIST_BACKSTOP_MS - 1 })).counts).toMatchObject({ relisted: 0 });
    const due = await t.pass(jiraWith(), { now: () => NOW + RELIST_BACKSTOP_MS });
    expect(userSearches(due.jira)).toBe(2);
    expect(due.enqueued).toEqual([]);
  });

  it('a signal that fails to write is re-listed on the next pass (safe default)', async () => {
    const t = await published();
    const failing: KeyValueStore = { get: <T>(k: string) => Promise.resolve(t.kv.get(k) as T | undefined), set: () => Promise.reject(new Error('kvs down')) };
    const first = await t.pass(jiraWith(), { store: failing });
    expect(first.counts).toMatchObject({ signalWriteFailed: 2 });
    expect(t.logs).toContainEqual(expect.objectContaining({ sweep: 'teamwork-graph', outcome: 'signal_write_failed' }));
    expect(userSearches((await t.pass()).jira)).toBe(2);
  });

  it('a failed enqueue stores no signal, so the change is re-listed and enqueued again next pass (idempotent)', async () => {
    const t = await published();
    await pass1(t);
    const anyone = schemeWith({ id: 99, permission: 'BROWSE_PROJECTS', holder: { type: 'anyone' } });
    await expect(t.pass(jiraWith(anyone), { pushPublications: () => Promise.reject(new Error('queue down')) })).rejects.toThrow('queue down');
    const retry = await t.pass(jiraWith(anyone));
    expect(retry.enqueued).toEqual(['p-a-v1', 'p-b-v1']);
    expect((await t.pass(jiraWith(anyone))).counts).toMatchObject({ skipped: 2 }); // stored now: no second re-list
  });

  it('a signal read the site refuses (403) re-lists as before and stores nothing; a 429 still stops the pass', async () => {
    const t = await published();
    const refused: Route = (r) => (r.path === '/rest/api/3/applicationrole' ? { status: 403, body: {} } : null);
    const first = await t.pass(jiraWith(refused));
    expect(userSearches(first.jira)).toBe(2);
    expect(first.counts).toMatchObject({ signalled: 2, relisted: 2 });
    expect(t.logs).toContainEqual(expect.objectContaining({ outcome: 'signal_failed', code: 'jira_forbidden' }));
    expect([...t.kv.keys()].filter((k) => k.startsWith('twg:signal:'))).toEqual([]);
    const limited: Route = (r) => (r.path === '/rest/api/3/applicationrole' ? { status: 429, body: {}, headers: { 'retry-after': '30' } } : null);
    const stopped = await t.pass(jiraWith(limited));
    expect(userSearches(stopped.jira)).toBe(0);
    expect(t.logs).toContainEqual(expect.objectContaining({ sweep: 'teamwork-graph', outcome: 'rate_limited' }));
  });

  /** The first pass after the change: no stored signal, so every published version is re-listed once. */
  async function pass1(t: Awaited<ReturnType<typeof published>>, jira = jiraWith()) {
    const r = await t.pass(jira);
    expect(r.counts).toMatchObject({ signalled: 2, relisted: 2, skipped: 0, signalWriteFailed: 0 });
    return r;
  }
});
