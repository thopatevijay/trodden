import { describe, expect, it, vi } from 'vitest';
import { replay, TRODJR, TRODJR_PROJECT } from '../../adapters/jira/replay';
import { memoryRunStore } from '../../adapters/sql/runs.fake';
import { sqlRunStore, type RunStore } from '../../adapters/sql/runs';
import { sqliteDb } from '../../adapters/sql/sqlite.testkit';
import { getCurrent, listProcedures } from '../../adapters/sql/versions';
import type { AccountId, ProcedureId, ProjectId } from '../../domain/ids';
import type { DiscoveryEvent } from '../consumers/pipeline';
import { start as startDiscovery } from './discovery';
import { NOT_FOUND } from '../guard';
import { listWorkTypes, type PageDeps } from './projectPage';

vi.mock('@forge/api', () => ({ default: {}, assumeTrustedRoute: (p: string) => p }));
vi.mock('@forge/sql', () => ({ sql: {}, migrationRunner: {} }));
vi.mock('@forge/events', () => ({ Queue: class {} }));

const ctx = { accountId: 'acc-01' as AccountId, projectId: TRODJR_PROJECT as ProjectId };

function deps(overrides: Partial<PageDeps> = {}) {
  const sent: DiscoveryEvent[] = [];
  const store = memoryRunStore();
  let t = 1_000;
  const d: PageDeps = {
    store,
    userJira: replay(...TRODJR),
    appJira: replay(...TRODJR),
    canStart: () => Promise.resolve(true),
    enqueue: (p) => {
      sent.splice(sent.length, 0, p);
      return Promise.resolve();
    },
    migrated: () => Promise.resolve({ state: 'ready', applied: [] }),
    now: () => t++,
    ...overrides,
  };
  return { d, sent, store };
}

describe('discovery.start', () => {
  it('uses the context project, never a projectId in the payload, and queues only { runId }', async () => {
    const { d, sent, store } = deps();
    const res = await startDiscovery({ payload: { issueTypeId: '10002', projectId: '99999' } }, ctx, d);
    expect(res).toMatchObject({ state: 'started', existing: false });
    const run = [...store.runs.values()][0];
    expect(run).toMatchObject({ projectId: '10214', issueTypeId: '10002', state: 'queued' });
    expect(sent).toHaveLength(1);
    expect(Object.keys(sent[0] ?? {})).toEqual(['runId']);
    expect(sent[0]).toEqual({ runId: (res as { runId: string }).runId });
  });

  it('rejects an issueTypeId that is not in the project', async () => {
    const { d, sent } = deps();
    expect(await startDiscovery({ payload: { issueTypeId: '99999' } }, ctx, d)).toBe(NOT_FOUND);
    expect(await startDiscovery({ payload: { issueTypeId: 'Task' } }, ctx, d)).toBe(NOT_FOUND);
    expect(sent).toHaveLength(0);
  });

  it('a second call while a run is active returns the same runId and queues nothing', async () => {
    const { d, sent } = deps();
    const first = await startDiscovery({ payload: { issueTypeId: '10002' } }, ctx, d);
    const second = await startDiscovery({ payload: { issueTypeId: '10002' } }, ctx, d);
    expect(second).toEqual({ state: 'started', runId: (first as { runId: string }).runId, existing: true });
    expect(sent).toHaveLength(1);
  });

  it('answers setting_up while migrations are pending', async () => {
    const { d } = deps({ migrated: () => Promise.resolve({ state: 'pending' }) });
    expect(await startDiscovery({ payload: { issueTypeId: '10002' } }, ctx, d)).toEqual({ state: 'setting_up' });
  });
});

describe('listWorkTypes', () => {
  it('lists the project’s work types with their latest run, and setting_up while pending', async () => {
    const { d } = deps();
    await startDiscovery({ payload: { issueTypeId: '10002' } }, ctx, d);
    const res = await listWorkTypes(ctx, d);
    expect(res).toMatchObject({ state: 'ready', canStart: true });
    const task = (res as unknown as { workTypes: { id: string; run: unknown }[] }).workTypes.find((w) => w.id === '10002');
    expect(task?.run).toMatchObject({ state: 'queued' });
    expect(await listWorkTypes(ctx, deps({ migrated: () => Promise.resolve({ state: 'pending' }) }).d)).toEqual({ state: 'setting_up' });
  });

  it('says whether the project is the live sample (the "Sample data" badge); absent → not the sample', async () => {
    expect(await listWorkTypes(ctx, deps().d)).toMatchObject({ state: 'ready', isSample: false });
    const asked: string[] = [];
    expect(await listWorkTypes(ctx, deps({ isSample: (p) => (asked.push(p), Promise.resolve(true)) }).d)).toMatchObject({ state: 'ready', isSample: true });
    expect(asked).toEqual([TRODJR_PROJECT]);
  });

  it('carries the kill switch for the global banner (M4-07): absent → off, a failed read → off, no Jira call', async () => {
    expect(await listWorkTypes(ctx, deps().d)).toMatchObject({ state: 'ready', killSwitch: false });
    expect(await listWorkTypes(ctx, deps({ killSwitch: () => Promise.resolve(true) }).d)).toMatchObject({ state: 'ready', killSwitch: true });
    expect(await listWorkTypes(ctx, deps({ killSwitch: () => Promise.reject(new Error('kvs down')) }).d)).toMatchObject({ state: 'ready', killSwitch: false });
  });

  it('an approved work type carries its current version and the run it was approved from; retired → null (BL-01, M2-GATE: home showed "Draft")', async () => {
    const approved = async (retiredAt: number | null) => {
      const sql = sqliteDb();
      sql.db.exec(`INSERT INTO work_procedure (id, project_id, issue_type_id, owner_account_id, created_by, created_at, retired_at) VALUES ('proc-1', '${TRODJR_PROJECT}', '10002', 'acc-02', 'acc-01', 1, ${retiredAt ?? 'NULL'})`);
      const insert = sql.db.prepare('INSERT INTO version (id, procedure_id, n, steps_json, approved_by, approved_at, from_cases, run_id, base_n) VALUES (?, ?, ?, ?, ?, ?, 50, ?, ?)');
      insert.run('v-1', 'proc-1', 1, '{}', 'acc-02', 100, 'run-a', 0);
      insert.run('v-2', 'proc-1', 2, '{}', 'acc-02', 200, 'run-b', 1);
      const res = (await listWorkTypes(ctx, deps({ procedures: (p) => listProcedures(p, { driver: sql.driver }) }).d)) as unknown as { workTypes: { id: string; current: unknown }[] };
      return { current: res.workTypes.find((w) => w.id === '10002')?.current, statements: sql.statements.length };
    };
    expect(await approved(null)).toEqual({ current: { n: 2, runId: 'run-b' }, statements: 1 });
    expect((await approved(500)).current).toBeNull();
  });

  /**
   * BL-01 7700893272 (live, 11.52.0): home said "Draft · Review draft" while the run page (getCurrent)
   * said "Approved v1" and MCP list-procedures said v1. Home must report exactly what getCurrent
   * reports, whichever run is newest and whether or not the version row links its run.
   */
  it('home reports the same current version as the run page (getCurrent) in every approval history (BL-01 7700893272)', async () => {
    type V = readonly [n: number, at: number, runId: string | null];
    const home = async (versions: readonly V[], retiredAt: number | null = null) => {
      const sql = sqliteDb();
      sql.db.exec(`INSERT INTO work_procedure (id, project_id, issue_type_id, owner_account_id, created_by, created_at, retired_at) VALUES ('proc-1', '${TRODJR_PROJECT}', '10002', 'acc-02', 'acc-01', 1, ${retiredAt ?? 'NULL'})`);
      const insert = sql.db.prepare("INSERT INTO version (id, procedure_id, n, steps_json, approved_by, approved_at, from_cases, run_id, base_n) VALUES (?, 'proc-1', ?, '{}', 'acc-02', ?, 50, ?, ?)");
      for (const [n, at, runId] of versions) insert.run(`v-${n}`, n, at, runId, n - 1);
      // The newest run is always a later draft (re-discovery after the approval), never the approved one.
      const { d, store } = deps({ procedures: (p) => listProcedures(p, { driver: sql.driver }) });
      store.latestRuns = () => Promise.resolve([{ issueTypeId: '10002', runId: 'run-z', state: 'drafted', errorCode: null, signal: null }]);
      const res = (await listWorkTypes(ctx, d)) as unknown as { workTypes: { id: string; current: { n: number; runId: string | null } | null }[] };
      const runPage = await getCurrent('proc-1' as ProcedureId, { driver: sql.driver });
      return { home: res.workTypes.find((w) => w.id === '10002')?.current ?? null, runPage: runPage === null ? null : { n: runPage.n, runId: runPage.runId } };
    };
    const cases: { versions: readonly V[]; retiredAt?: number; want: { n: number; runId: string | null } | null }[] = [
      { versions: [[1, 100, 'run-a']], want: { n: 1, runId: 'run-a' } },
      { versions: [[1, 100, null]], want: { n: 1, runId: null } },
      { versions: [[1, 100, 'run-a'], [2, 200, 'run-b']], want: { n: 2, runId: 'run-b' } },
      { versions: [[1, 100, 'run-a'], [2, 200, 'run-a']], want: { n: 2, runId: 'run-a' } },
      { versions: [[1, 100, 'run-a'], [2, 200, 'run-b']], retiredAt: 300, want: null },
      { versions: [[1, 100, 'run-a'], [2, 200, 'run-b'], [3, 400, 'run-c']], retiredAt: 300, want: { n: 3, runId: 'run-c' } },
    ];
    for (const c of cases) {
      const got = await home(c.versions, c.retiredAt ?? null);
      expect(got.runPage).toEqual(c.want);
      expect(got.home).toEqual(c.want);
    }
  });
});

describe('project home: a run refused for not enough signal (M4-GATE #51, v1.0.1)', () => {
  /** Task on TROD had 0 resolved items: collect refused (`NOT_ENOUGH_SIGNAL`) and home said "Run failed". */
  const refused = async (store: RunStore, issueTypeId: string, code: string) => {
    const procedureId = await store.ensureProcedure(TRODJR_PROJECT, issueTypeId, 'acc-01', 1);
    const id = `run-${issueTypeId}`;
    await store.insertRun({ id, procedureId, startedBy: 'acc-01', at: 2 });
    await store.transition(id, 'queued', 'failed', 3, { errorCode: code });
    await store.writeResult(id, REFUSAL, 3);
  };
  const REFUSAL = JSON.stringify({ version: 2, kind: 'not-enough-signal', cases: 12, refusal: { kind: 'not-enough-signal', cases: 12, activities: 2, needCases: 30, needActivities: 3 } });

  it('both run stores return the newest run per work type with its error code', async () => {
    const want = [{ issueTypeId: '10002', runId: 'run-10002', state: 'failed', errorCode: 'NOT_ENOUGH_SIGNAL', signal: { cases: 12, activities: 2 } }];
    const memory = memoryRunStore();
    await refused(memory, '10002', 'NOT_ENOUGH_SIGNAL');
    expect(await memory.latestRuns(TRODJR_PROJECT)).toEqual(want);
    // The SQL store over SQLite: the row as the collect consumer leaves it (state failed, error_code set).
    const sql = sqliteDb();
    sql.db.exec(`INSERT INTO work_procedure (id, project_id, issue_type_id, owner_account_id, created_by, created_at, retired_at) VALUES ('proc-1', '${TRODJR_PROJECT}', '10002', NULL, 'acc-01', 1, NULL)`);
    sql.db.exec('ALTER TABLE run ADD COLUMN error_code TEXT NULL');
    sql.db.exec('CREATE TABLE run_result (run_id TEXT PRIMARY KEY, result_json TEXT NOT NULL, created_at INTEGER NOT NULL)'); // the testkit's run table is the minimal one (runs.test.ts adds columns the same way)
    sql.db.exec("INSERT INTO run (id, procedure_id, state, created_at, updated_at, started_by, error_code) VALUES ('run-10002', 'proc-1', 'failed', 2, 3, 'acc-01', 'NOT_ENOUGH_SIGNAL')");
    sql.db.prepare('INSERT INTO run_result (run_id, result_json, created_at) VALUES (?, ?, 3)').run('run-10002', REFUSAL);
    expect(await sqlRunStore({ driver: sql.driver }).latestRuns(TRODJR_PROJECT)).toEqual(want);
  });

  it('the home row carries the error code, so the badge can tell a refusal from a failure', async () => {
    const { d, store } = deps();
    await refused(store, '10002', 'NOT_ENOUGH_SIGNAL');
    const res = (await listWorkTypes(ctx, d)) as unknown as { workTypes: { id: string; run: unknown }[] };
    expect(res.workTypes.find((w) => w.id === '10002')?.run).toEqual({ runId: 'run-10002', state: 'failed', errorCode: 'NOT_ENOUGH_SIGNAL', signal: { cases: 12, activities: 2 } });
  });
});
