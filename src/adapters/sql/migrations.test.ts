import { createHash } from 'node:crypto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import lock from './migrations.lock.json';

// @forge/sql only exists inside the Forge runtime: replace its runner with a fake that behaves like
// the real one (dedupes enqueued names, skips names already recorded, returns the applied names).
const fake = vi.hoisted(() => {
  const state = { enqueued: [] as { name: string; sql: string }[], recorded: new Set<string>(), runs: 0, failNext: false };
  const runner = {
    enqueue(name: string, sql: string) {
      if (!state.enqueued.some((m) => m.name === name)) state.enqueued.push({ name, sql });
      return runner;
    },
    run(): Promise<string[]> {
      state.runs += 1;
      if (state.failNext) {
        state.failNext = false;
        return Promise.reject(new Error('MigrationExecutionError'));
      }
      const todo = state.enqueued.filter((m) => !state.recorded.has(m.name)).map((m) => m.name);
      todo.forEach((n) => state.recorded.add(n));
      return Promise.resolve(todo);
    },
  };
  return { state, runner };
});
vi.mock('@forge/sql', () => ({ migrationRunner: fake.runner }));

const { MIGRATIONS, runMigrations } = await import('./migrations');
const { ensureMigrated, resetEnsureMigratedForTests } = await import('./ensureMigrated');
const { handler } = await import('../../handlers/lifecycle');

const sha256 = (s: string): string => createHash('sha256').update(s).digest('hex');

beforeEach(() => {
  fake.state.enqueued = [];
  fake.state.recorded = new Set();
  fake.state.runs = 0;
  fake.state.failNext = false;
  resetEnsureMigratedForTests();
  vi.restoreAllMocks();
});

describe('migration list', () => {
  it('has unique, well-formed IDs in ascending vNNN order', () => {
    const ids = MIGRATIONS.map((m) => m.id);
    expect(new Set(ids).size).toBe(ids.length);
    ids.forEach((id, i) => expect(id).toMatch(new RegExp(`^v${String(i).padStart(3, '0')}_[a-z0-9_]+$`)));
  });

  it('is append-only: every locked migration is still there, in place, with unchanged SQL', () => {
    expect(MIGRATIONS.length).toBeGreaterThanOrEqual(lock.length);
    lock.forEach((locked, i) => {
      const m = MIGRATIONS[i];
      expect(m?.id).toBe(locked.id);
      expect(sha256(m?.sql ?? '')).toBe(locked.sha256);
    });
  });

  it('locks every migration (a new entry adds its lock line in the same commit)', () => {
    expect(lock.map((l) => l.id)).toEqual(MIGRATIONS.map((m) => m.id));
  });

  it('starts with the v000_app_meta bootstrap table', () => {
    expect(MIGRATIONS[0]?.sql).toBe('CREATE TABLE IF NOT EXISTS app_meta (k VARCHAR(64) PRIMARY KEY, v VARCHAR(255))');
  });
});

describe('runMigrations', () => {
  it('enqueues the list in order and returns what the runner applied', async () => {
    expect(await runMigrations()).toEqual(MIGRATIONS.map((m) => m.id));
    expect(fake.state.enqueued.map((m) => m.name)).toEqual(MIGRATIONS.map((m) => m.id));
  });

  it('applies nothing the second time (idempotent upgrade)', async () => {
    await runMigrations();
    expect(await runMigrations()).toEqual([]);
  });
});

describe('ensureMigrated', () => {
  it('runs the runner once per invocation, however many callers await it', async () => {
    const [a, b] = await Promise.all([ensureMigrated(), ensureMigrated()]);
    await ensureMigrated();
    expect(fake.state.runs).toBe(1);
    expect(a).toEqual(['v000_app_meta']);
    expect(b).toBe(a);
  });

  it('retries after a failure instead of caching the rejection', async () => {
    fake.state.failNext = true;
    await expect(ensureMigrated()).rejects.toThrow('MigrationExecutionError');
    expect(await ensureMigrated()).toEqual(['v000_app_meta']);
    expect(fake.state.runs).toBe(2);
  });
});

describe('lifecycle handler', () => {
  it('logs one migrations JSON line with the applied IDs', async () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => undefined);
    await handler({ eventType: 'avi:forge:installed:app', app: { version: '2.0.0' } });
    expect(log).toHaveBeenCalledTimes(1);
    const line = JSON.parse(String(log.mock.calls[0]?.[0])) as Record<string, unknown>;
    expect(line).toMatchObject({ event: 'migrations', applied: ['v000_app_meta'], trigger: 'avi:forge:installed:app' });
    expect(typeof line['ms']).toBe('number');
  });

  it('logs applied: [] when everything is already migrated', async () => {
    fake.state.recorded.add('v000_app_meta');
    const log = vi.spyOn(console, 'log').mockImplementation(() => undefined);
    await handler({ eventType: 'avi:forge:upgraded:app' });
    expect(JSON.parse(String(log.mock.calls[0]?.[0]))).toMatchObject({ event: 'migrations', applied: [] });
  });

  it('logs migrations_failed and rethrows on error', async () => {
    fake.state.failNext = true;
    const err = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    await expect(handler({})).rejects.toThrow();
    expect(JSON.parse(String(err.mock.calls[0]?.[0]))).toMatchObject({ event: 'migrations_failed', trigger: 'unknown' });
  });
});
