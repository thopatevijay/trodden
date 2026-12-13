/** Test-only seed for the privacy trigger tests: rows in every table that holds an account ID. */
import type { SqliteDb } from '../../adapters/sql/sqlite.testkit';
import { DAY_MS } from '../../domain/privacy/retention';

export const NOW = Date.UTC(2026, 11, 12, 12);
export const CLOSED = 'test-account-closed-0002'; // synthetic; stands in for the docs' closed test account
export const ACTIVE = 'test-account-active-0001'; // synthetic; stands in for the docs' active test account

export function seed(t: SqliteDb): void {
  const run = (sql: string, ...p: (string | number | null)[]) => t.db.prepare(sql).run(...p);
  run('INSERT INTO work_procedure VALUES (?,?,?,?,?,?,NULL)', 'proc-1', '10214', '10002', CLOSED, CLOSED, NOW - 200 * DAY_MS);
  run('INSERT INTO work_procedure VALUES (?,?,?,?,?,?,NULL)', 'proc-2', '10214', '10003', ACTIVE, ACTIVE, NOW - 150 * DAY_MS);
  run("INSERT INTO run VALUES ('run-1','proc-1','drafted',?,?,?)", NOW - 200 * DAY_MS, NOW - 199 * DAY_MS, CLOSED);
  run("INSERT INTO version (id, procedure_id, n, steps_json, approved_by, approved_at, from_cases, base_n) VALUES ('v-1','proc-1',1,'[]',?,?,40,0)", CLOSED, NOW - 190 * DAY_MS);
  run("INSERT INTO version (id, procedure_id, n, steps_json, approved_by, approved_at, from_cases, base_n) VALUES ('v-2','proc-2',1,'[]',?,?,40,0)", ACTIVE, NOW - 140 * DAY_MS);
  run("INSERT INTO drift_alert VALUES ('d-1','proc-1',1,'skip:status:3',?,3,10,'reconfirmed',?,?,?)", NOW - 120 * DAY_MS, CLOSED, NOW - 119 * DAY_MS, NOW - 120 * DAY_MS);
  const audit = (id: string, kind: string, actor: string, ageDays: number) =>
    run('INSERT INTO audit VALUES (?,?,?,?,1,?,?,?)', id, `${kind}:${id}`, kind, 'proc-1', actor, '{}', NOW - ageDays * DAY_MS);
  audit('a-old-1', 'agent_read', ACTIVE, 91);
  audit('a-old-2', 'agent_read', CLOSED, 120);
  audit('a-old-3', 'agent_read', ACTIVE, 365);
  audit('a-new-1', 'agent_read', ACTIVE, 89);
  audit('a-new-2', 'agent_read', CLOSED, 1);
  audit('appr-old', 'approval', CLOSED, 190);
  audit('drift-old', 'drift_decision', CLOSED, 119);
  audit('pub-old', 'publication', ACTIVE, 140);
}
