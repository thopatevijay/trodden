// The class itself (the package root exports only its singleton); the test needs two instances.
import { MigrationRunner } from '@forge/sql/out/migration';
import { describe, expect, it } from 'vitest';
import { MIGRATIONS, runMigrations } from './migrations';

/**
 * BL-01 (M1-GATE): on a fresh install the `installed:app` trigger and the first resolver ran migrations
 * at the same time in two containers. This drives two real `@forge/sql` MigrationRunner instances
 * against one database, interleaving every statement, to show that both runs succeed and the schema
 * ends complete. The database is a small in-memory stand-in for Forge SQL's DDL semantics: a guarded
 * CREATE is a no-op on an existing table, an unguarded one fails like MySQL's ER_TABLE_EXISTS_ERROR.
 */
function sharedDb() {
  const tables = new Set<string>();
  const recorded: { id: number; name: string; migratedAt: string }[] = [];
  const tick = () => new Promise<void>((resolve) => setImmediate(resolve));
  const executeDDL = async (q: string) => {
    await tick();
    if (/^SELECT id, name, migratedAt FROM __migrations/.test(q)) return { rows: [...recorded] };
    const m = /^CREATE TABLE (IF NOT EXISTS )?(\w+)/.exec(q);
    if (m === null) throw new Error(`unexpected DDL: ${q.slice(0, 40)}`);
    const [, guarded, name] = m as unknown as [string, string | undefined, string];
    if (tables.has(name) && guarded === undefined) throw Object.assign(new Error(`Table '${name}' already exists`), { code: 'ER_TABLE_EXISTS_ERROR' });
    tables.add(name);
    return { rows: [] };
  };
  const client = {
    executeDDL,
    prepare: () => ({
      bindParams: (name: string) => ({
        execute: async () => {
          await tick();
          recorded.push({ id: recorded.length + 1, name, migratedAt: new Date(0).toISOString() });
          return { rows: { affectedRows: 1 } };
        },
      }),
    }),
  };
  // The runner only calls executeDDL and prepare().bindParams().execute().
  const runner = () => new MigrationRunner(client as unknown as ConstructorParameters<typeof MigrationRunner>[0]);
  return { tables, recorded, runner };
}

const ALL = MIGRATIONS.map((m) => m.id);
const TABLES = MIGRATIONS.map((m) => (/^CREATE TABLE IF NOT EXISTS (\w+)/.exec(m.sql) as RegExpExecArray)[1]);

describe('two concurrent runMigrations calls against the Forge runner (BL-01, M1-GATE)', () => {
  it('both succeed and the schema is complete', async () => {
    const db = sharedDb();
    const [a, b] = await Promise.all([runMigrations(db.runner()), runMigrations(db.runner())]);
    expect(a).toEqual(ALL);
    expect(b).toEqual(ALL);
    expect([...db.tables].filter((t) => t !== '__migrations').sort()).toEqual([...TABLES].sort());
    // Both runs record each name; the runner treats a name as applied if any row holds it.
    expect(await runMigrations(db.runner())).toEqual([]);
  });

  it('the stand-in does catch the race: an unguarded CREATE fails in the second runner', async () => {
    const db = sharedDb();
    const unguarded = (r: MigrationRunner) => ({ enqueue: (n: string, s: string) => r.enqueue(n, s.replace('IF NOT EXISTS ', '')), run: () => r.run() });
    const results = await Promise.allSettled([runMigrations(unguarded(db.runner())), runMigrations(unguarded(db.runner()))]);
    expect(results.map((r) => r.status).sort()).toEqual(['fulfilled', 'rejected']);
  });
});
