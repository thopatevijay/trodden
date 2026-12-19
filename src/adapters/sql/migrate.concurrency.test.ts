// The class itself (the package root exports only its singleton); the test needs two instances.
import { ForgeSQLAPIError, MigrationExecutionError } from '@forge/sql/out/errors';
import { MigrationRunner } from '@forge/sql/out/migration';
import { DatabaseSync } from 'node:sqlite';
import { beforeEach, describe, expect, it } from 'vitest';
import { ensureMigrated, errorDetail, resetMigrateForTests, retryWaitMs, RUN_BUDGET_MS } from './migrate';
import { logLine } from '../log';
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

/**
 * M4-GATE (#51, v1.0.1): the fresh production install of 5.2.0 raced THREE first calls (`adminHealth`,
 * `twg.status`, `sample.status`) in three containers on an empty database. All three logged
 * `ERROR migrations_run code=ForgeSQLError` after 2.2 to 4.7 s, the M4-10 single inline retry included,
 * yet together they had applied v000..v017: every run made progress, then failed partway, and the next
 * lone run (30 s later) applied only v018..v021. The log line carries the error's class name only (the
 * logger's allow-list keeps no message text), so the stand-in models what the timeline shows: DDL from
 * concurrent runners contends, and a CREATE that reaches the database while another runner's CREATE is
 * still executing fails with a Forge SQL API error (which the real runner wraps in
 * `MigrationExecutionError`, class name `ForgeSQLError`). The one that got there first completes. Time
 * is scaled so that a lone run in the stand-in, measured first, stands for the slowest full run measured
 * live (7 s); the retry waits and the run budget are the production ones under the same scale, so CPU
 * load on the test machine stretches all of them together.
 */
function contendedDb(ddlMs = 2) {
  const db = new DatabaseSync(':memory:');
  db.exec('CREATE TABLE catalogue (name TEXT PRIMARY KEY)');
  const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
  let inFlight = 0;
  let contended = 0;
  const contention = () =>
    new ForgeSQLAPIError({ status: 500, statusText: 'Internal Server Error', traceId: null }, { code: 'SQL_EXECUTION_ERROR', message: 'SQL execution error', context: {} });
  const executeDDL = async (q: string) => {
    await sleep(0);
    if (q.startsWith('SELECT id, name, migratedAt FROM __migrations')) return { rows: db.prepare('SELECT id, name, migratedAt FROM __migrations').all() };
    const m = /^CREATE TABLE IF NOT EXISTS (\w+)/.exec(q);
    if (m === null) throw new Error(`unexpected DDL: ${q.slice(0, 40)}`);
    if (inFlight > 0) {
      contended += 1;
      throw contention();
    }
    inFlight += 1;
    try {
      await sleep(ddlMs);
      if (m[1] === '__migrations') db.exec("CREATE TABLE IF NOT EXISTS __migrations (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, migratedAt TEXT NOT NULL DEFAULT '1970-01-01')");
      else db.prepare('INSERT OR IGNORE INTO catalogue (name) VALUES (?)').run(m[1] as string);
      return { rows: [] };
    } finally {
      inFlight -= 1;
    }
  };
  const client = {
    executeDDL,
    prepare: (q: string) => ({
      bindParams: (name: string) => ({
        execute: async () => {
          await sleep(0);
          if (!q.startsWith('INSERT INTO __migrations')) throw new Error(`unexpected statement: ${q.slice(0, 40)}`);
          return { rows: { affectedRows: Number(db.prepare('INSERT INTO __migrations (name) VALUES (?)').run(name).changes) } };
        },
      }),
    }),
  };
  const runner = () => new MigrationRunner(client as unknown as ConstructorParameters<typeof MigrationRunner>[0]);
  const tables = () => db.prepare('SELECT name FROM catalogue ORDER BY name').all().map((r) => String(r['name']));
  return { runner, tables, contended: () => contended };
}

/** A deterministic random source per container, so the jitter differs between them like it does live. */
const seeded = (seed: number) => () => {
  seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648;
  return seed / 2_147_483_648;
};

describe('three concurrent first calls on an empty database (M4-GATE #51, v1.0.1)', () => {
  beforeEach(() => resetMigrateForTests());

  /** The slowest full migration run measured live (3 to 7 s, M3-GATE). */
  const SLOWEST_RUN_MS = 7_000;
  const callers = [
    { installation: 'container-a', source: 'adminHealth', seed: 1 },
    { installation: 'container-b', source: 'twg.status', seed: 2 },
    { installation: 'container-c', source: 'sample', seed: 3 },
  ];

  it('all three end ready, the schema is complete, and no error-level migrations_run line is logged', async () => {
    const lone = contendedDb();
    const t0 = performance.now();
    await runMigrations(lone.runner());
    const scale = SLOWEST_RUN_MS / (performance.now() - t0);
    const db = contendedDb();
    const out: Record<string, unknown>[] = [];
    const sink = (l: string) => out.push(JSON.parse(l) as Record<string, unknown>);
    const results = await Promise.all(
      callers.map((c) => {
        const random = seeded(c.seed);
        return ensureMigrated({
          installation: c.installation,
          runner: db.runner(),
          source: c.source,
          sink,
          waitMs: 25_000 / scale,
          retryWaitMs: (attempt: number) => retryWaitMs(random, attempt) / scale,
          budgetMs: RUN_BUDGET_MS / scale,
        });
      }),
    );
    expect(db.contended()).toBeGreaterThan(0);
    expect(results.map((r) => r.state)).toEqual(['ready', 'ready', 'ready']);
    expect(db.tables()).toEqual([...TABLES].sort());
    expect(await runMigrations(db.runner())).toEqual([]);
    expect(out.filter((l) => l['event'] === 'migrations_run' && l['level'] === 'error')).toEqual([]);
    expect(out).toHaveLength(3);
    // A run that needed retries says so once, at warn, with how many attempts it took.
    for (const l of out.filter((x) => x['state'] === 'retried')) expect(l).toMatchObject({ level: 'warn', code: 'ForgeSQLError', component: 'migrationRunner' });
  });

  it('the stand-in reproduces the live failure: three bare concurrent runs, and more than one fails partway', async () => {
    const db = contendedDb();
    const results = await Promise.allSettled([runMigrations(db.runner()), runMigrations(db.runner()), runMigrations(db.runner())]);
    expect(results.filter((r) => r.status === 'rejected').length).toBeGreaterThanOrEqual(2);
    const reasons = results.flatMap((r) => (r.status === 'rejected' ? [r.reason as Error] : []));
    expect(reasons.every((e) => e.name === 'ForgeSQLError')).toBe(true);
  });
});

describe('a migration failure logs codes that tell one failure from another (M4-GATE #51)', () => {
  it('names the step, the Forge SQL API code, the database code and the HTTP status, never the message', () => {
    const api = new ForgeSQLAPIError(
      { status: 400, statusText: 'Bad Request', traceId: 't' },
      { code: 'SQL_EXECUTION_ERROR', message: "Table 'run' already exists", context: { debug: { code: 'ER_TABLE_EXISTS_ERROR', errno: 1050 } } },
    );
    const err = new MigrationExecutionError('v002_run', ['v002_run', 'v003_run_active'], api);
    expect(err.name).toBe('ForgeSQLError');
    const line = JSON.parse(logLine('error', 'migrations_run', { code: err.name, ...errorDetail(err) })) as Record<string, unknown>;
    expect(line).toMatchObject({ code: 'ForgeSQLError', migration: 'v002_run', sqlCode: 'SQL_EXECUTION_ERROR', dbCode: 'ER_TABLE_EXISTS_ERROR', httpStatus: 400 });
    expect(JSON.stringify(line)).not.toContain('already exists');
  });

  it('an error from the runner’s first statements (no step yet) still carries its API code', () => {
    const api = new ForgeSQLAPIError({ status: 500, statusText: 'x', traceId: null }, { code: 'QUERY_TIMED_OUT', message: 'm' });
    expect(errorDetail(api)).toMatchObject({ migration: undefined, sqlCode: 'QUERY_TIMED_OUT', httpStatus: 500 });
    expect(errorDetail(new Error('plain'))).toEqual({ migration: undefined, sqlCode: undefined, dbCode: undefined, httpStatus: undefined });
  });
});
