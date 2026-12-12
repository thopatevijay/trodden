import { migrationRunner } from '@forge/sql';

/**
 * Forge SQL schema migrations (ADR-0023), applied in order by `migrationRunner`, which records each
 * applied ID in its own `__migrations` table and skips it next time.
 *
 * APPEND-ONLY: never edit, reorder, rename or remove an entry once it is on `main`. A schema change is
 * a new entry at the end. `migrations.lock.json` pins every shipped ID and the SHA-256 of its SQL;
 * `migrations.test.ts` fails if a locked entry changes. Add the new entry's line to the lock in the
 * same commit.
 */
export interface Migration {
  readonly id: string;
  readonly sql: string;
}

export const MIGRATIONS: readonly Migration[] = [
  {
    id: 'v000_app_meta',
    sql: 'CREATE TABLE IF NOT EXISTS app_meta (k VARCHAR(64) PRIMARY KEY, v VARCHAR(255))',
  },
];

/** The subset of `MigrationRunner` this module uses; lets tests pass a fake. */
export interface Runner {
  enqueue(name: string, statement: string): unknown;
  run(): Promise<string[]>;
}

/** Enqueues every migration (the runner ignores an ID it already holds) and runs the pending ones. */
export async function runMigrations(runner: Runner = migrationRunner): Promise<string[]> {
  for (const m of MIGRATIONS) runner.enqueue(m.id, m.sql);
  return runner.run();
}
