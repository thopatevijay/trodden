// The class itself (the package root exports only its singleton); the test needs two instances.
import { MigrationRunner } from '@forge/sql/out/migration';
import { DatabaseSync } from 'node:sqlite';
import { beforeEach, describe, expect, it } from 'vitest';
import { ensureMigrated, resetMigrateForTests } from './migrate';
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

/**
 * M4-10 (BL-01 7778554576): the M3-GATE fresh install raced `adminHealth` and `sample.status` in two
 * containers on an empty database; the loser logged `ERROR migrations_run code=ForgeSQLError`. This is
 * one shared SQLite database (the `__migrations` table and a catalogue of created tables) behind two real
 * `MigrationRunner` instances, one per container. Container B's first CREATE fails the way Forge SQL
 * fails on a race, a duplicate-object error, and succeeds when it runs again.
 */
function sqliteSharedDb() {
  const db = new DatabaseSync(':memory:');
  db.exec('CREATE TABLE catalogue (name TEXT PRIMARY KEY)');
  const tick = () => new Promise<void>((resolve) => setImmediate(resolve));
  const duplicateObject = (name: string) =>
    Object.assign(new Error('Unknown SQL execution error'), {
      name: 'ForgeSQLAPIError',
      code: 'SQL_EXECUTION_ERROR',
      context: { debug: { code: 'ER_TABLE_EXISTS_ERROR', errno: 1050, sqlMessage: `Table '${name}' already exists` } },
    });
  const client = (raceOnFirstCreate: boolean) => {
    let raced = !raceOnFirstCreate;
    const executeDDL = async (q: string) => {
      await tick();
      if (q.startsWith('CREATE TABLE IF NOT EXISTS __migrations')) {
        db.exec("CREATE TABLE IF NOT EXISTS __migrations (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, migratedAt TEXT NOT NULL DEFAULT '1970-01-01')");
        return { rows: [] };
      }
      if (q.startsWith('SELECT id, name, migratedAt FROM __migrations')) return { rows: db.prepare('SELECT id, name, migratedAt FROM __migrations').all() };
      const m = /^CREATE TABLE (IF NOT EXISTS )?(\w+)/.exec(q);
      if (m === null) throw new Error(`unexpected DDL: ${q.slice(0, 40)}`);
      const [, guarded, name] = m as unknown as [string, string | undefined, string];
      if (!raced) {
        raced = true;
        throw duplicateObject(name);
      }
      const added = db.prepare(`INSERT ${guarded === undefined ? '' : 'OR IGNORE '}INTO catalogue (name) VALUES (?)`);
      try {
        added.run(name);
      } catch {
        throw duplicateObject(name);
      }
      return { rows: [] };
    };
    return {
      executeDDL,
      prepare: (q: string) => ({
        bindParams: (name: string) => ({
          execute: async () => {
            await tick();
            if (!q.startsWith('INSERT INTO __migrations')) throw new Error(`unexpected statement: ${q.slice(0, 40)}`);
            return { rows: { affectedRows: Number(db.prepare('INSERT INTO __migrations (name) VALUES (?)').run(name).changes) } };
          },
        }),
      }),
    };
  };
  const runner = (raceOnFirstCreate = false) => new MigrationRunner(client(raceOnFirstCreate) as unknown as ConstructorParameters<typeof MigrationRunner>[0]);
  const tables = () => db.prepare('SELECT name FROM catalogue ORDER BY name').all().map((r) => String(r['name']));
  return { runner, tables };
}

describe('two concurrent first calls on an empty database (M4-10, BL-01 7778554576)', () => {
  beforeEach(() => resetMigrateForTests());

  const sinkLines = () => {
    const out: Record<string, unknown>[] = [];
    return { out, sink: (l: string) => out.push(JSON.parse(l) as Record<string, unknown>) };
  };

  it('both end ready, the loser retries once inline, and no error-level migrations_run line is logged', async () => {
    const db = sqliteSharedDb();
    const { out, sink } = sinkLines();
    const [a, b] = await Promise.all([
      ensureMigrated({ installation: 'container-a', runner: db.runner(), source: 'adminHealth', sink, retryWaitMs: 5 }),
      ensureMigrated({ installation: 'container-b', runner: db.runner(true), source: 'sample', sink, retryWaitMs: 5 }),
    ]);
    expect(a).toEqual({ state: 'ready', applied: ALL });
    expect(b.state).toBe('ready');
    expect(db.tables()).toEqual([...TABLES].sort());
    expect(await runMigrations(db.runner())).toEqual([]);

    expect(out.filter((l) => l['event'] === 'migrations_run' && l['level'] === 'error')).toEqual([]);
    expect(out).toHaveLength(2);
    expect(out).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ level: 'info', state: 'ready', trigger: 'adminHealth', component: 'migrationRunner' }),
        expect.objectContaining({ level: 'warn', state: 'retried', code: 'ForgeSQLError', trigger: 'sample', component: 'migrationRunner' }),
      ]),
    );
  });

  it('the stand-in does race: without the inline retry container B would fail', async () => {
    const db = sqliteSharedDb();
    const results = await Promise.allSettled([runMigrations(db.runner()), runMigrations(db.runner(true))]);
    expect(results.map((r) => r.status)).toEqual(['fulfilled', 'rejected']);
  });
});
