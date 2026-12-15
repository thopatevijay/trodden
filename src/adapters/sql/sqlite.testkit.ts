/**
 * Test-only: a real SQL engine (Node's built-in `node:sqlite`) behind the `SqlDriver` interface, with
 * the columns of the Forge SQL tables the privacy and sample code touch. MySQL-only DDL (ENUM, JSON, inline
 * INDEX) is simplified; the statements under test are the production ones. Not imported by product code.
 */
import { DatabaseSync } from 'node:sqlite';
import type { SqlDriver, SqlValue } from './client';

const TABLES = [
  'CREATE TABLE work_procedure (id TEXT PRIMARY KEY, project_id TEXT NOT NULL, issue_type_id TEXT NOT NULL, owner_account_id TEXT NULL, created_by TEXT NOT NULL, created_at INTEGER NOT NULL, retired_at INTEGER NULL)',
  'CREATE TABLE run (id TEXT PRIMARY KEY, procedure_id TEXT NOT NULL, state TEXT NOT NULL, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, started_by TEXT NOT NULL)',
  "CREATE TABLE version (id TEXT PRIMARY KEY, procedure_id TEXT NOT NULL, n INTEGER NOT NULL, steps_json TEXT NOT NULL, approved_by TEXT NOT NULL, approved_at INTEGER NOT NULL, from_cases INTEGER NOT NULL, run_id TEXT NULL, base_n INTEGER NOT NULL, twg_status TEXT NOT NULL DEFAULT 'pending', twg_reason TEXT NULL, CONSTRAINT uq_version_procedure_n UNIQUE (procedure_id, n))",
  'CREATE TABLE drift_alert (id TEXT PRIMARY KEY, procedure_id TEXT NOT NULL, version_n INTEGER NOT NULL, deviation_key TEXT NOT NULL, window_end INTEGER NOT NULL, k INTEGER NOT NULL, window_n INTEGER NOT NULL, resolution TEXT NULL, resolved_by TEXT NULL, resolved_at INTEGER NULL, created_at INTEGER NOT NULL, CONSTRAINT uq_drift_alert_window UNIQUE (procedure_id, version_n, deviation_key, window_end))',
  'CREATE TABLE drift_alert_resolution (id TEXT PRIMARY KEY, alert_id TEXT NOT NULL UNIQUE, procedure_id TEXT NOT NULL, version_n INTEGER NOT NULL, deviation_key TEXT NOT NULL, resolution TEXT NOT NULL, role TEXT NOT NULL, resolved_by TEXT NOT NULL, note TEXT NULL, run_id TEXT NULL, created_at INTEGER NOT NULL)',
  'CREATE TABLE sample (project_id TEXT PRIMARY KEY, project_key TEXT NOT NULL, state TEXT NOT NULL, seed_index INTEGER NOT NULL DEFAULT 0, total INTEGER NOT NULL, ground_truth TEXT NOT NULL, generation INTEGER NOT NULL DEFAULT 1, schema_json TEXT NULL, error_code TEXT NULL, created_by TEXT NOT NULL, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL)',
  'CREATE TABLE sample_case (id TEXT PRIMARY KEY, project_id TEXT NOT NULL, seed_index INTEGER NOT NULL, issue_id TEXT NULL, steps_done INTEGER NOT NULL DEFAULT 0, claimed_gen INTEGER NOT NULL, claimed_at INTEGER NOT NULL, done_at INTEGER NULL)',
  'CREATE TABLE sample_object (id TEXT PRIMARY KEY, project_id TEXT NOT NULL, kind TEXT NOT NULL, object_id TEXT NOT NULL, created_at INTEGER NOT NULL, removed_at INTEGER NULL)',
  'CREATE TABLE conformance_check (id TEXT PRIMARY KEY, issue_id TEXT NOT NULL, resolved_at INTEGER NOT NULL, version_n INTEGER NOT NULL, procedure_id TEXT NOT NULL, verdict TEXT NOT NULL, deviations_json TEXT NOT NULL, created_at INTEGER NOT NULL, CONSTRAINT uq_conformance_check_issue_resolution_version UNIQUE (issue_id, resolved_at, version_n))',
  'CREATE TABLE sample_batch (id TEXT PRIMARY KEY, project_id TEXT NOT NULL, batch_seed INTEGER NOT NULL, size INTEGER NOT NULL, state TEXT NOT NULL, done_n INTEGER NOT NULL DEFAULT 0, error_code TEXT NULL, created_by TEXT NOT NULL, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL)',
  'CREATE TABLE sop (id TEXT PRIMARY KEY, procedure_id TEXT NOT NULL, rev INTEGER NOT NULL, text_body TEXT NOT NULL, sentences_json TEXT NOT NULL, created_by TEXT NOT NULL, created_at INTEGER NOT NULL, CONSTRAINT uq_sop_procedure_rev UNIQUE (procedure_id, rev))',
  'CREATE TABLE sop_mapping (id TEXT PRIMARY KEY, procedure_id TEXT NOT NULL, rev INTEGER NOT NULL, sentence_idx INTEGER NOT NULL, mapping_json TEXT NOT NULL, source TEXT NOT NULL, reason TEXT NULL, created_at INTEGER NOT NULL, CONSTRAINT uq_sop_mapping_sentence UNIQUE (procedure_id, rev, sentence_idx))',
  'CREATE TABLE sop_decision (id TEXT PRIMARY KEY, idem_key TEXT NOT NULL UNIQUE, procedure_id TEXT NOT NULL, rev INTEGER NOT NULL, sentence_idx INTEGER NOT NULL, action TEXT NOT NULL, mapping_json TEXT NULL, decided_by TEXT NOT NULL, role TEXT NOT NULL, created_at INTEGER NOT NULL)',
  'CREATE TABLE run_label (run_id TEXT PRIMARY KEY, labels_json TEXT NOT NULL, created_at INTEGER NOT NULL)',
  'CREATE TABLE run_suggestion (run_id TEXT PRIMARY KEY, suggestions_json TEXT NOT NULL, outcome TEXT NOT NULL, sampled INTEGER NOT NULL, created_at INTEGER NOT NULL)',
  'CREATE TABLE suggestion_decision (id TEXT PRIMARY KEY, idem_key TEXT NOT NULL UNIQUE, run_id TEXT NOT NULL, item_idx INTEGER NOT NULL, action TEXT NOT NULL, quote TEXT NULL, sources_json TEXT NULL, decided_by TEXT NOT NULL, role TEXT NOT NULL, created_at INTEGER NOT NULL)',
  'CREATE TABLE audit (id TEXT PRIMARY KEY, idem_key TEXT NOT NULL UNIQUE, kind TEXT NOT NULL, procedure_id TEXT NULL, version_n INTEGER NULL, actor_account_id TEXT NOT NULL, data_json TEXT NOT NULL, created_at INTEGER NOT NULL)',
];

/**
 * Whether a statement has a subquery inside a `JOIN … ON` clause. Forge SQL answers a correlated one
 * (`LEFT JOIN version v ON … AND v.n = (SELECT MAX(n) … WHERE procedure_id = p.id)`) with
 * ER_UNKNOWN_ERROR (live, 2026-12-14, BL-01 7691606098) while SQLite accepts it. A derived table
 * (`JOIN (SELECT …) m ON …`) and a subquery in `WHERE` or the select list are fine. The ON clause runs
 * to the next JOIN, WHERE, GROUP BY, HAVING, ORDER BY or LIMIT.
 */
export function hasSubqueryInJoinOn(sql: string): boolean {
  return /\bJOIN\b[^]*?\bON\b(?:(?!\b(?:JOIN|WHERE|GROUP|HAVING|ORDER|LIMIT)\b)[^])*?\(\s*SELECT\b/i.test(sql);
}

export interface SqliteDb {
  readonly driver: SqlDriver;
  readonly db: DatabaseSync;
  /** Every statement executed through the driver, with its bound values. */
  readonly statements: { sql: string; params: SqlValue[] }[];
  all<T>(sql: string, ...params: (string | number | null)[]): T[];
}

export function sqliteDb(): SqliteDb {
  const db = new DatabaseSync(':memory:');
  for (const t of TABLES) db.exec(t);
  const statements: { sql: string; params: SqlValue[] }[] = [];
  const driver: SqlDriver = {
    prepare: (q: string) => ({
      bindParams: (...params: SqlValue[]) => ({
        execute: () => {
          statements.push({ sql: q, params });
          // Forge SQL rejects a bound LIMIT (live, 2026-12-14, BL-01 7687749739); SQLite would accept it,
          // so the test engine refuses it the same way and the bug class can't pass tests again.
          if (/\bLIMIT\s+\?/i.test(q)) {
            return Promise.reject(Object.assign(new Error('Incorrect arguments to LIMIT'), { code: 'SQL_EXECUTION_ERROR', context: { debug: { code: 'ER_WRONG_ARGUMENTS', errno: 1210 } } }));
          }
          if (hasSubqueryInJoinOn(q)) {
            return Promise.reject(Object.assign(new Error('Unknown SQL execution error'), { code: 'SQL_EXECUTION_ERROR', context: { debug: { code: 'ER_UNKNOWN_ERROR', errno: 1105 } } }));
          }
          const stmt = db.prepare(q.replace(/^INSERT IGNORE/i, 'INSERT OR IGNORE').replace(/ FROM DUAL /i, ' ')); // MySQL → SQLite dialect
          const args = params.map((p) => (typeof p === 'boolean' ? Number(p) : p));
          if (/^\s*select/i.test(q)) return Promise.resolve({ rows: stmt.all(...args) });
          try {
            return Promise.resolve({ rows: { affectedRows: Number(stmt.run(...args).changes) } });
          } catch (err: unknown) {
            // A UNIQUE collision, shaped like the recorded Forge SQL error (fixtures/sql/M2-08-duplicate-key-error.json).
            if (err instanceof Error && /UNIQUE constraint failed/.test(err.message)) {
              return Promise.reject(Object.assign(new Error('Unknown SQL execution error'), { code: 'SQL_EXECUTION_ERROR', context: { debug: { code: 'ER_DUP_ENTRY', errno: 1062 } } }));
            }
            throw err;
          }
        },
      }),
    }),
  };
  return { driver, db, statements, all: <T>(sql: string, ...params: (string | number | null)[]) => db.prepare(sql).all(...params) as T[] };
}
