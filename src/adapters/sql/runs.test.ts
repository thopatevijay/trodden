import { describe, expect, it } from 'vitest';
import { ERROR_DETAIL_MAX, failuresSince, pendingPublications, recentRuns, recordRunStep, sqlRunStore } from './runs';
import { latestForSweep } from './twg';
import { sqliteDb, type SqliteDb } from './sqlite.testkit';

/** Runs the production statements on a real SQL engine (node:sqlite). */
function seeded(): SqliteDb {
  const t = sqliteDb();
  // The testkit's tables carry only the privacy columns; add the v002 run metrics (v005 twg_status is in the testkit).
  const cols = ['step TEXT NULL', 'collect_ms INTEGER NULL', 'mine_ms INTEGER NULL', 'label_ms INTEGER NULL', 'cases_n INTEGER NULL', 'llm_calls INTEGER NOT NULL DEFAULT 0', 'tokens_in INTEGER NOT NULL DEFAULT 0', 'tokens_out INTEGER NOT NULL DEFAULT 0', 'error_code TEXT NULL', 'error_detail TEXT NULL'];
  for (const c of cols) t.db.exec(`ALTER TABLE run ADD COLUMN ${c}`);
  t.db.exec("INSERT INTO work_procedure (id, project_id, issue_type_id, created_by, created_at) VALUES ('proc-1', '10214', '10002', 'acc-1', 1)");
  return t;
}

const insertRun = (t: SqliteDb, id: string, at: number, state = 'queued') =>
  t.db.prepare("INSERT INTO run (id, procedure_id, state, created_at, updated_at, started_by) VALUES (?, 'proc-1', ?, ?, ?, 'acc-1')").run(id, state, at, at);

type Row = Record<string, unknown>;

describe('run timings (M1-04)', () => {
  it('the consumer transition writes collect_ms, mine_ms and cases_n with one UPDATE keyed by run_id', async () => {
    const t = seeded();
    insertRun(t, 'run-1', 1, 'collecting');
    const store = sqlRunStore({ driver: t.driver });
    expect(await store.transition('run-1', 'collecting', 'mining', 10, { casesN: 60, collectMs: 820 })).toBe(true);
    expect(await store.transition('run-1', 'mining', 'labelling', 11, { mineMs: 4 })).toBe(true);
    expect(t.all<Row>('SELECT state, cases_n, collect_ms, mine_ms FROM run')).toEqual([{ state: 'labelling', cases_n: 60, collect_ms: 820, mine_ms: 4 }]);
  });

  it('recordRunStep sets the step timing and accumulates LLM calls and tokens, in one statement', async () => {
    const t = seeded();
    insertRun(t, 'run-1', 1);
    const opts = { client: { driver: t.driver }, now: () => 50 };
    expect(await recordRunStep('run-1', 'label', { ms: 1900.4, llmCalls: 1, tokensIn: 51_400, tokensOut: 205 }, opts)).toBe(true);
    expect(await recordRunStep('run-1', 'label', { llmCalls: 1, tokensIn: 100, tokensOut: 5 }, opts)).toBe(true);
    expect(t.all<Row>('SELECT label_ms, llm_calls, tokens_in, tokens_out, updated_at FROM run')).toEqual([{ label_ms: 1900, llm_calls: 2, tokens_in: 51_500, tokens_out: 210, updated_at: 50 }]);
    expect(t.statements.filter((s) => s.sql.startsWith('UPDATE run'))).toHaveLength(2);
    expect(t.statements.every((s) => s.sql.includes('WHERE id = ?'))).toBe(true);
  });

  it('recordRunStep caps error_detail at 500 characters and reports a missing run', async () => {
    const t = seeded();
    insertRun(t, 'run-1', 1);
    const opts = { client: { driver: t.driver } };
    await recordRunStep('run-1', 'collect', { errorCode: 'jira_error', errorDetail: 'x'.repeat(900) }, opts);
    const [row] = t.all<{ error_detail: string; error_code: string }>('SELECT error_code, error_detail FROM run');
    expect(row?.error_code).toBe('jira_error');
    expect(row?.error_detail).toHaveLength(ERROR_DETAIL_MAX);
    expect(await recordRunStep('nope', 'mine', { ms: 1 }, opts)).toBe(false);
  });
});

describe('health reads (M1-04)', () => {
  it('recentRuns returns the newest 20 runs with their timings, newest first', async () => {
    const t = seeded();
    for (let i = 1; i <= 25; i++) insertRun(t, `run-${i}`, i);
    t.db.exec("UPDATE run SET state = 'drafted', collect_ms = 820, mine_ms = 3, cases_n = 60, tokens_in = 7 WHERE id = 'run-25'");
    const runs = await recentRuns({ driver: t.driver });
    expect(runs).toHaveLength(20);
    expect(runs[0]).toEqual({ runId: 'run-25', projectId: '10214', issueTypeId: '10002', state: 'drafted', createdAt: 25, updatedAt: 25, collectMs: 820, mineMs: 3, labelMs: null, casesN: 60, llmCalls: 0, tokensIn: 7, tokensOut: 0, errorCode: null, approvedN: null });
    expect(runs[19]?.runId).toBe('run-6');
  });

  it('recentRuns carries the newest version approved from each run, so an approved run is not badged "Draft" (BL-01 7700893272)', async () => {
    const t = seeded();
    insertRun(t, 'run-a', 1, 'drafted');
    insertRun(t, 'run-b', 2, 'drafted');
    insertRun(t, 'run-c', 3, 'drafted');
    const insert = t.db.prepare("INSERT INTO version (id, procedure_id, n, steps_json, approved_by, approved_at, from_cases, run_id, base_n) VALUES (?, 'proc-1', ?, '{}', 'acc-1', ?, 50, ?, ?)");
    insert.run('v-1', 1, 10, 'run-a', 0);
    insert.run('v-2', 2, 20, 'run-b', 1);
    insert.run('v-3', 3, 30, 'run-b', 2);
    const runs = await recentRuns({ driver: t.driver });
    expect(runs.map((r) => [r.runId, r.approvedN])).toEqual([
      ['run-c', null],
      ['run-b', 3],
      ['run-a', 1],
    ]);
    expect(t.statements).toHaveLength(1);
  });

  it('failuresSince groups failed runs in the window by error_code, most first', async () => {
    const t = seeded();
    insertRun(t, 'old', 1, 'failed');
    insertRun(t, 'a', 100, 'failed');
    insertRun(t, 'b', 101, 'failed');
    insertRun(t, 'c', 102, 'failed');
    insertRun(t, 'd', 103, 'drafted');
    t.db.exec("UPDATE run SET error_code = 'jira_error' WHERE id IN ('old', 'a', 'b')");
    t.db.exec("UPDATE run SET error_code = 'rate_limited' WHERE id = 'c'");
    expect(await failuresSince(50, { driver: t.driver })).toEqual([
      { code: 'jira_error', count: 2 },
      { code: 'rate_limited', count: 1 },
    ]);
  });

  it('pendingPublications counts current versions pending, failed or not connected (M3-06)', async () => {
    const t = seeded();
    t.db.exec("INSERT INTO work_procedure (id, project_id, issue_type_id, created_by, created_at, retired_at) VALUES ('proc-2', '10214', '10003', 'acc-1', 1, NULL), ('proc-3', '10214', '10004', 'acc-1', 1, NULL), ('proc-4', '10214', '10005', 'acc-1', 1, 5), ('proc-5', '10214', '10006', 'acc-1', 1, NULL)");
    const v = t.db.prepare("INSERT INTO version (id, procedure_id, n, steps_json, approved_by, approved_at, from_cases, base_n, twg_status, twg_reason) VALUES (?, ?, ?, '[]', 'acc-1', 1, 60, 0, ?, ?)");
    expect(await pendingPublications({ driver: t.driver })).toBe(0);
    v.run('v1', 'proc-1', 1, 'pending', null); // superseded by v2: not counted
    v.run('v2', 'proc-1', 2, 'done', 'audience:k');
    v.run('v3', 'proc-2', 1, 'not_published', 'not_connected');
    v.run('v4', 'proc-3', 1, 'failed', 'twg_503');
    v.run('v5', 'proc-4', 1, 'pending', null); // retired after approval: not counted
    v.run('v6', 'proc-5', 1, 'not_published', 'unpublishable:anyone:k'); // shown with its reason, not pending
    expect(await pendingPublications({ driver: t.driver })).toBe(2);
  });

  it('latestForSweep lists each procedure\'s newest version once, skipping retired-after-approval ones, in one statement (M3-06)', async () => {
    const t = seeded();
    t.db.exec("INSERT INTO work_procedure (id, project_id, issue_type_id, created_by, created_at, retired_at) VALUES ('proc-2', '10214', '10003', 'acc-1', 1, NULL), ('proc-3', '10214', '10004', 'acc-1', 1, 5)");
    const v = t.db.prepare("INSERT INTO version (id, procedure_id, n, steps_json, approved_by, approved_at, from_cases, base_n, twg_status, twg_reason) VALUES (?, ?, ?, '[]', 'acc-1', ?, 60, 0, ?, ?)");
    v.run('v1', 'proc-1', 1, 1, 'done', 'audience:k');
    v.run('v2', 'proc-1', 2, 2, 'pending', null);
    v.run('v3', 'proc-2', 1, 1, 'failed', 'twg_503');
    v.run('v4', 'proc-3', 1, 1, 'pending', null); // retired after approval: not swept
    t.statements.length = 0;
    const swept = await latestForSweep({ driver: t.driver });
    expect(swept.map((s) => [s.procedureId, s.versionId, s.n, s.status.kind])).toEqual([
      ['proc-1', 'v2', 2, 'pending'],
      ['proc-2', 'v3', 1, 'failed'],
    ]);
    expect(t.statements).toHaveLength(1);
  });
});
