/**
 * Test-only: a real SQL engine (Node's built-in `node:sqlite`) behind the `SqlDriver` interface, with
 * the columns of the Forge SQL tables the privacy code touches. MySQL-only DDL (ENUM, JSON, inline
 * INDEX) is simplified; the statements under test are the production ones. Not imported by product code.
 */
import { DatabaseSync } from 'node:sqlite';
import type { SqlDriver, SqlValue } from './client';

const TABLES = [
  'CREATE TABLE work_procedure (id TEXT PRIMARY KEY, project_id TEXT NOT NULL, issue_type_id TEXT NOT NULL, owner_account_id TEXT NULL, created_by TEXT NOT NULL, created_at INTEGER NOT NULL, retired_at INTEGER NULL)',
  'CREATE TABLE run (id TEXT PRIMARY KEY, procedure_id TEXT NOT NULL, state TEXT NOT NULL, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, started_by TEXT NOT NULL)',
  'CREATE TABLE version (id TEXT PRIMARY KEY, procedure_id TEXT NOT NULL, n INTEGER NOT NULL, steps_json TEXT NOT NULL, approved_by TEXT NOT NULL, approved_at INTEGER NOT NULL, from_cases INTEGER NOT NULL, run_id TEXT NULL, base_n INTEGER NOT NULL, CONSTRAINT uq_version_procedure_n UNIQUE (procedure_id, n))',
  'CREATE TABLE drift_alert (id TEXT PRIMARY KEY, procedure_id TEXT NOT NULL, version_n INTEGER NOT NULL, deviation_key TEXT NOT NULL, window_end INTEGER NOT NULL, k INTEGER NOT NULL, window_n INTEGER NOT NULL, resolution TEXT NULL, resolved_by TEXT NULL, resolved_at INTEGER NULL, created_at INTEGER NOT NULL)',
  'CREATE TABLE audit (id TEXT PRIMARY KEY, idem_key TEXT NOT NULL UNIQUE, kind TEXT NOT NULL, procedure_id TEXT NULL, version_n INTEGER NULL, actor_account_id TEXT NOT NULL, data_json TEXT NOT NULL, created_at INTEGER NOT NULL)',
];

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
          const stmt = db.prepare(q.replace(/^INSERT IGNORE/i, 'INSERT OR IGNORE')); // MySQL → SQLite dialect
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
