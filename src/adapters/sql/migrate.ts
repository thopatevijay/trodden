import { log, type LogSink } from '../log';
import { runMigrations, type Runner } from './migrations';

/**
 * The one migration entry point (ADR-0023). The lifecycle trigger calls it on install and on major
 * upgrades; every resolver and consumer that touches SQL calls it first, because a resolver can run
 * before the lifecycle event finishes and `upgraded:app` fires on major versions only.
 *
 * `migrationRunner.run()` starts at most once per invocation: the run is memoised at module level and
 * every caller awaits the same promise. A failure is kept for `retryAfterMs` (longer than a 25 s
 * resolver) before a later call may retry, so a warm container does not keep a failure forever.
 *
 * The call that starts a run logs one `migrations_run` line when it settles, naming its `source` (the
 * trigger, resolver or consumer), so the logs show which path applied which migrations (BL-01: the lazy
 * resolver path used to log nothing). Two containers may run concurrently: every step is an
 * `IF NOT EXISTS`-guarded CREATE TABLE, so both succeed (`migrate.concurrency.test.ts`).
 */
export type MigrationState =
  | { readonly state: 'ready'; readonly applied: readonly string[] }
  /** Still running after `waitMs`; the UI shows "Setting up…" and asks again. */
  | { readonly state: 'pending' }
  | { readonly state: 'error'; readonly error: string };

export interface EnsureOptions {
  /** How long to wait for the run before answering `pending`. Default 8 s. */
  readonly waitMs?: number;
  /** How long a failure is kept before a later call retries. Default 30 s. */
  readonly retryAfterMs?: number;
  /** Test seam: the migration runner. Defaults to `@forge/sql`'s. */
  readonly runner?: Runner;
  /** Who asked: the trigger, resolver or consumer name, logged on the run it starts. Default `unknown`. */
  readonly source?: string;
  /** Test seam: the clock. */
  readonly now?: () => number;
  /** Test seam: where the `migrations_run` line goes. */
  readonly sink?: LogSink;
}

export const DEFAULT_WAIT_MS = 8_000;
export const DEFAULT_RETRY_AFTER_MS = 30_000;

interface Memo {
  done: Promise<MigrationState>;
  settled: MigrationState | null;
  failedAt: number | null;
}

let memo: Memo | null = null;

const errorText = (err: unknown): string => (err instanceof Error ? `${err.name}: ${err.message}` : 'unknown error').slice(0, 300);

function start(options: EnsureOptions, now: () => number): Memo {
  const m: Memo = { done: Promise.resolve({ state: 'pending' }), settled: null, failedAt: null };
  const started = now();
  const trigger = options.source ?? 'unknown';
  m.done = (options.runner === undefined ? runMigrations() : runMigrations(options.runner)).then(
    (applied): MigrationState => {
      log('info', 'migrations_run', { state: 'ready', applied, ms: now() - started, trigger }, options.sink);
      return (m.settled = { state: 'ready', applied });
    },
    (err: unknown): MigrationState => {
      m.failedAt = now();
      m.settled = { state: 'error', error: errorText(err) };
      log('error', 'migrations_run', { state: 'error', code: err instanceof Error ? err.name : 'unknown', ms: m.failedAt - started, trigger }, options.sink);
      return m.settled;
    },
  );
  return m;
}

const timeout = (ms: number): Promise<MigrationState> =>
  new Promise((resolve) => {
    const t = setTimeout(() => resolve({ state: 'pending' }), ms);
    if (typeof t === 'object' && 'unref' in t) t.unref();
  });

/** `ready` once every migration is applied; `pending` while it runs; `error` if it failed. Never throws. */
export async function ensureMigrated(options: EnsureOptions = {}): Promise<MigrationState> {
  const now = options.now ?? Date.now;
  const retryAfter = options.retryAfterMs ?? DEFAULT_RETRY_AFTER_MS;
  if (memo?.failedAt != null && now() - memo.failedAt >= retryAfter) memo = null;
  memo ??= start(options, now);
  if (memo.settled !== null) return memo.settled;
  return Promise.race([memo.done, timeout(options.waitMs ?? DEFAULT_WAIT_MS)]);
}

/** Test seam: forget the memoised run. */
export function resetMigrateForTests(): void {
  memo = null;
}
