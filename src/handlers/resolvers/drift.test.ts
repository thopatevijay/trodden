import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { fixture, replay as replayJira, TRODJR, TRODJR_PROJECT, TRODJR_TASK, type Route } from '../../adapters/jira/replay';
import { insertAlert } from '../../adapters/sql/drift';
import { memoryRunStore } from '../../adapters/sql/runs.fake';
import { sqliteDb } from '../../adapters/sql/sqlite.testkit';
import { approveVersion, getCurrent } from '../../adapters/sql/versions';
import type { AccountId, IssueId, ProcedureId, ProjectId } from '../../domain/ids';
import { buildVersionSteps } from '../../domain/procedure/version';
import { checkIssue } from '../consumers/conformance-check';
import type { RunResultV2 } from '../consumers/pipeline';
import { GUARD, guarded, NOT_FOUND, type Permissions } from '../guard';
import { RESOLVERS } from './index';
import { badge, exception, listDrift, parseNote, reconfirm, revise, type DriftListView, type DriftResolverDeps } from './drift';

vi.mock('@forge/api', () => ({ default: {}, assumeTrustedRoute: (p: string) => p }));
vi.mock('@forge/events', () => ({ Queue: class {} }));
vi.mock('@forge/kvs', () => ({ kvs: {} }));
vi.mock('@forge/sql', () => ({ sql: {}, migrationRunner: {} }));

const OWNER = 'acc-02' as AccountId;
const ADMIN = 'acc-01' as AccountId;
const OTHER = 'acc-09' as AccountId;
/** The memory run store names the first procedure `proc-1`; SQL uses the same ID. */
const P = 'proc-1' as ProcedureId;
/** The recorded TRODJR run_result: v1 is approved from it. */
const RESULT = JSON.parse(readFileSync('fixtures/runs/TRODJR-run-result.json', 'utf8')) as Extract<RunResultV2, { kind: 'draft' }>;
const RECORDED = (fixture('P1-search-max100.json').body as { issues: { id: string; key: string; fields: Record<string, unknown> }[] }).issues;
const KEY = 'order:status:3';

/** `issue/bulkfetch` as the user over the recorded search issues (keys only); one ID is hidden from the viewer. */
const HIDDEN = RECORDED[9]?.id ?? '';
const BULKFETCH: Route = (req) => {
  if (req.path !== '/rest/api/3/issue/bulkfetch') return null;
  const ids = (req.body as { issueIdsOrKeys: string[] }).issueIdsOrKeys;
  return { status: 200, body: { issues: RECORDED.filter((i) => ids.includes(i.id) && i.id !== HIDDEN).map((i) => ({ id: i.id, key: i.key, fields: { summary: '' } })), issueErrors: [] } };
};
/** `GET /issue/{id}` for the consumer (as in conformance-check.test.ts: the recorded issue object plus its project). */
const ISSUE: Route = (req) => {
  const m = /^\/rest\/api\/3\/issue\/(\d+)\?fields=/.exec(req.path);
  const hit = m === null ? undefined : RECORDED.find((i) => i.id === m[1]);
  return hit === undefined ? null : { status: 200, body: { ...hit, fields: { ...hit.fields, project: { id: TRODJR_PROJECT } } } };
};

async function setup(admins: readonly string[] = [ADMIN], browsable: readonly string[] = [TRODJR_PROJECT]) {
  const sql = sqliteDb();
  const client = { driver: sql.driver };
  sql.db.exec(`INSERT INTO work_procedure (id, project_id, issue_type_id, owner_account_id, created_by, created_at) VALUES ('${P}', '${TRODJR_PROJECT}', '${TRODJR_TASK}', '${OWNER}', '${ADMIN}', 1)`);
  const built = buildVersionSteps(RESULT.draft, { wording: {}, rejected: [] }, [...new Set(RESULT.mining.variants.flatMap((v) => v.trace))]);
  if (!built.ok) throw new Error(built.error);
  await approveVersion({ procedureId: P, baseN: 0, steps: built.steps, approvedBy: OWNER, approvedAt: Date.UTC(2026, 11, 1) }, client);
  // Ten checks after approval, from the recorded issues: four with an order deviation (the alert's key).
  for (const [i, issue] of RECORDED.slice(0, 10).entries()) {
    const deviating = i < 4;
    const deviations = deviating ? [{ kind: 'order', key: KEY, ref: 'status:3' }] : [];
    sql.db.exec(`INSERT INTO conformance_check (id, issue_id, resolved_at, version_n, procedure_id, verdict, deviations_json, created_at) VALUES ('c${i}', '${issue.id}', ${Date.UTC(2026, 11, 2) + i}, 1, '${P}', '${deviating ? 'deviating' : 'conforming'}', '${JSON.stringify({ deviations, unknownActivities: [] })}', 1)`);
  }
  await insertAlert({ procedureId: P, versionN: 1, deviationKey: KEY, windowEnd: Date.UTC(2026, 11, 2) + 9, k: 4, windowN: 10, createdAt: 5 }, client, () => 'alert-1');
  const store = memoryRunStore();
  expect(await store.ensureProcedure(TRODJR_PROJECT, TRODJR_TASK, ADMIN, 1)).toBe(P);
  const pushed: { runId: string }[] = [];
  let viewer: AccountId = ADMIN;
  const perms = (): Permissions => ({ canBrowse: (ids) => Promise.resolve(new Set(ids.filter((id) => browsable.includes(id)))), isProjectAdmin: () => Promise.resolve(admins.includes(viewer)), isSiteAdmin: () => Promise.resolve(false) });
  const deps: DriftResolverDeps = {
    client,
    store,
    perms,
    userJira: replayJira(BULKFETCH, ...TRODJR),
    threshold: () => Promise.resolve({ k: 3, n: 10 }),
    enqueue: (e) => Promise.resolve(void pushed.push(e)),
    audit: { driver: sql.driver },
    now: () => Date.UTC(2026, 11, 10),
    newId: () => 'res-1',
  };
  const as = (who: AccountId) => {
    viewer = who;
    return { accountId: who, projectId: TRODJR_PROJECT as ProjectId };
  };
  return { sql, client, store, pushed, deps, as, perms };
}

const req = (payload: Record<string, unknown>) => ({ payload, context: {} });

describe('drift.list', () => {
  it('returns the open alert with its window cases (keys as the viewer), the rate and the threshold', async () => {
    const { deps, as } = await setup();
    const view = (await listDrift(req({ procedureId: P }), as(OWNER), deps)) as DriftListView;
    expect(view).toMatchObject({ ok: true, procedureId: P, versionN: 1, threshold: { k: 3, n: 10 }, canDecide: true, workflowChange: null });
    expect(view.rate).toEqual({ conforming: 6, checked: 10, workflowChanged: 0, rate: 0.6 });
    expect(view.alerts).toHaveLength(1);
    const [a] = view.alerts;
    expect(a).toMatchObject({ id: 'alert-1', deviationKey: KEY, kind: 'order', statusId: '3', k: 4, windowN: 10, hidden: 1 });
    expect(a?.label).toBe('In Progress');
    expect(a?.deviated.map((c) => c.key)).toEqual(RECORDED.slice(0, 4).map((i) => i.key));
    expect(a?.followed).toHaveLength(6);
    expect(a?.followed.find((c) => c.id === HIDDEN)?.key).toBeNull();
  });

  it('workflow changed: the unknown status (named now) and the cases not compared, with their keys; never an alert', async () => {
    const { sql, deps, as } = await setup();
    const issue = RECORDED[20];
    sql.db.exec(`INSERT INTO conformance_check (id, issue_id, resolved_at, version_n, procedure_id, verdict, deviations_json, created_at) VALUES ('wc', '${issue?.id ?? ''}', ${Date.UTC(2026, 11, 3)}, 1, '${P}', 'workflow_changed', '{"deviations":[],"unknownActivities":["status:10033"]}', 7)`);
    const view = (await listDrift(req({ procedureId: P }), as(OWNER), deps)) as DriftListView;
    expect(view.workflowChange).toMatchObject({ statuses: [{ id: '10033', name: expect.any(String) as string }], checks: 1, cases: [{ id: issue?.id, key: issue?.key }] });
    expect(view.alerts.map((a) => a.id)).toEqual(['alert-1']);
  });

  it('a user who is neither owner nor admin reads it with canDecide false; another project or a bad ID is not found', async () => {
    const { deps, as } = await setup([]);
    expect(await listDrift(req({ procedureId: P }), as(OTHER), deps)).toMatchObject({ canDecide: false });
    expect(await listDrift(req({ procedureId: P }), { accountId: OTHER, projectId: '10016' as ProjectId }, deps)).toBe(NOT_FOUND);
    expect(await listDrift(req({ procedureId: 'nope' }), as(OTHER), deps)).toBe(NOT_FOUND);
  });

  it('a user without BROWSE gets "not found" from drift.list (the guard), and the resolver map guards every drift.* by browse', async () => {
    const { deps, perms } = await setup([ADMIN], []);
    const guardedList = guarded('browse', (r, ctx) => listDrift(r, ctx, deps), perms);
    expect(await guardedList({ payload: { procedureId: P }, context: { accountId: OWNER, extension: { project: { id: TRODJR_PROJECT } } } })).toBe(NOT_FOUND);
    for (const key of ['drift.list', 'drift.reconfirm', 'drift.exception', 'drift.revise', 'drift.badge']) expect(RESOLVERS[key]?.[GUARD]).toBe('browse');
  });
});

describe('decisions: owner or project admin only', () => {
  it('a non-owner non-admin calling reconfirm, exception or revise is refused, and nothing is written or queued', async () => {
    const { sql, deps, as, pushed } = await setup([]);
    for (const fn of [reconfirm, exception, revise]) expect(await fn(req({ procedureId: P, alertId: 'alert-1' }), as(OTHER), deps)).toBe(NOT_FOUND);
    expect(sql.all('SELECT id FROM drift_alert_resolution')).toEqual([]);
    expect(sql.all('SELECT id FROM audit')).toEqual([]);
    expect(pushed).toEqual([]);
  });

  it('the owner reconfirms: one resolution row and its audit twin; a second decision is CONFLICT', async () => {
    const { sql, deps, as } = await setup();
    expect(await reconfirm(req({ procedureId: P, alertId: 'alert-1' }), as(OWNER), deps)).toEqual({ ok: true });
    expect(sql.all('SELECT resolution, role, resolved_by FROM drift_alert_resolution')).toEqual([{ resolution: 'reconfirmed', role: 'owner', resolved_by: OWNER }]);
    expect(sql.all('SELECT idem_key, kind FROM audit')).toEqual([{ idem_key: 'drift_decision:alert-1', kind: 'drift_decision' }]);
    expect(await exception(req({ procedureId: P, alertId: 'alert-1' }), as(ADMIN), deps)).toEqual({ ok: false, error: 'CONFLICT' });
    const after = (await listDrift(req({ procedureId: P }), as(OWNER), deps)) as DriftListView;
    expect(after.alerts).toEqual([]);
    expect(after.resolved).toEqual([{ id: 'alert-1', kind: 'order', label: 'In Progress', statusId: '3', resolution: 'reconfirmed', role: 'owner', at: Date.UTC(2026, 11, 10) }]);
  });

  it('a project admin takes an exception with a note (stored as plain text); a bad note is refused', async () => {
    const { sql, deps, as } = await setup();
    expect(await exception(req({ procedureId: P, alertId: 'alert-1', note: 'x'.repeat(281) }), as(ADMIN), deps)).toEqual({ ok: false, error: 'bad_request', reason: 'bad_note' });
    expect(await exception(req({ procedureId: P, alertId: 'alert-1', note: '  Waived by legal for Q4.\nSee policy.  ' }), as(ADMIN), deps)).toEqual({ ok: true });
    expect(sql.all('SELECT resolution, role, note FROM drift_alert_resolution')).toEqual([{ resolution: 'exception', role: 'admin', note: 'Waived by legal for Q4.\nSee policy.' }]);
    expect(parseNote('a\u0007b')).toEqual({ ok: false });
    expect(parseNote('   ')).toEqual({ ok: true, note: null });
  });
});

describe('drift.revise (AC 4)', () => {
  it('enqueues a run carrying only { runId }; approving it creates v2, and later checks use v2', async () => {
    const { sql, client, store, pushed, deps, as } = await setup();
    const res = await revise(req({ procedureId: P, alertId: 'alert-1' }), as(OWNER), deps);
    expect(res).toMatchObject({ ok: true });
    const runId = (res as { runId: string }).runId;
    expect(pushed).toEqual([{ runId }]);
    expect(Object.keys(pushed[0] ?? {})).toEqual(['runId']);
    expect(await store.getRun(runId)).toMatchObject({ state: 'queued', procedureId: P });
    expect(sql.all('SELECT resolution, run_id FROM drift_alert_resolution')).toEqual([{ resolution: 'revised', run_id: runId }]);
    // The owner reviews and approves v2 through M2-08's guarded insert, from base_n = 1.
    const v1 = await getCurrent(P, client);
    if (v1 === null) throw new Error('no v1');
    expect(await approveVersion({ procedureId: P, baseN: 1, steps: { ...v1.steps, runId: runId as never }, approvedBy: OWNER, approvedAt: Date.UTC(2026, 11, 11) }, client)).toEqual({ ok: true, n: 2 });
    // A case resolved after v2's approval is checked against v2 (M3-03's consumer on the recorded changelog).
    const later = RECORDED.find((i) => Date.parse(String(i.fields.resolutiondate)) > 0);
    if (later === undefined) throw new Error('no issue');
    sql.db.exec(`UPDATE version SET approved_at = 1 WHERE n = 2`);
    const outcome = await checkIssue(later.id as IssueId, { jira: replayJira(ISSUE, ...TRODJR), client, enqueue: () => Promise.resolve(), afterCheck: () => Promise.resolve(), now: () => 9, log: () => undefined, newId: () => 'check-after-v2' });
    expect(outcome).toBe('checked');
    // The new check is found by its own ID. (Filtering on `id NOT LIKE 'c%'` hid it whenever the random
    // UUID started with "c", about 1 run in 16: the BL-01 flake.)
    expect(sql.all("SELECT version_n FROM conformance_check WHERE id = 'check-after-v2'")).toEqual([{ version_n: 2 }]);
    expect(sql.all(`SELECT version_n FROM conformance_check WHERE issue_id = '${later.id}' ORDER BY version_n`)).toEqual([{ version_n: 1 }, { version_n: 2 }]);
  });
});

describe('drift.badge', () => {
  it('counts open alerts only in projects the user can browse, with one bulk permission call', async () => {
    const { sql, deps, as, perms } = await setup();
    sql.db.exec(`INSERT INTO work_procedure (id, project_id, issue_type_id, owner_account_id, created_by, created_at) VALUES ('proc-x', '10999', '10002', NULL, 'acc-01', 1)`);
    sql.db.exec(`INSERT INTO version (id, procedure_id, n, steps_json, approved_by, approved_at, from_cases, run_id, base_n) VALUES ('vx', 'proc-x', 1, '{}', 'acc-01', 1, 30, NULL, 0)`);
    await insertAlert({ procedureId: 'proc-x' as ProcedureId, versionN: 1, deviationKey: KEY, windowEnd: 9, k: 3, windowN: 10, createdAt: 9 }, deps.client, () => 'alert-x');
    let calls = 0;
    const counting = { ...deps, perms: () => ({ ...perms(), canBrowse: (ids: readonly ProjectId[]) => ((calls += 1), perms().canBrowse(ids)) }) };
    expect(await badge(req({}), as(OWNER), counting)).toEqual({ ok: true, projectId: TRODJR_PROJECT, total: 1, procedures: [{ procedureId: P, projectId: TRODJR_PROJECT, issueTypeId: TRODJR_TASK, versionN: 1, open: 1 }] });
    expect(calls).toBe(1);
  });

  it('before migrations finish (pending or failed) it is empty and reads no table (BL-01, M2-GATE: ER_NO_SUCH_TABLE)', async () => {
    const { sql, deps, as } = await setup();
    for (const state of [{ state: 'pending' as const }, { state: 'error' as const, error: 'x' }]) {
      const before = sql.statements.length;
      expect(await badge(req({}), as(OWNER), { ...deps, migrated: () => Promise.resolve(state) })).toEqual({ ok: true, projectId: TRODJR_PROJECT, total: 0, procedures: [] });
      expect(sql.statements.length).toBe(before);
    }
    expect((await badge(req({}), as(OWNER), { ...deps, migrated: () => Promise.resolve({ state: 'ready', applied: [] }) })) as { total: number }).toMatchObject({ total: 1 });
  });
});
