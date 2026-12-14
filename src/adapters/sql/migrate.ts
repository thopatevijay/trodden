import { getAppContext } from '@forge/api';
import { log, type LogSink } from '../log';
import { runMigrations, type Runner } from './migrations';

/**
 * The one migration entry point (ADR-0023). The lifecycle trigger calls it on install and on major
 * upgrades; every resolver and consumer that touches SQL calls it first, because a resolver can run
 * before the lifecycle event finishes and `upgraded:app` fires on major versions only.
 *
 * `migrationRunner.run()` starts at most once per installation in a container: the run is memoised at
 * module level, keyed by the installation, and every caller awaits the same promise. The key matters
 * because a warm container outlives an uninstall + reinstall, whose new installation has an empty
 * database (BL-01, M2-04). The install/upgrade trigger passes `fresh` and always runs the runner. A failure is kept for `retryAfterMs` (longer than a 25 s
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
  /** Discard a settled memo and run the runner again (the lifecycle trigger). An in-flight run is joined. */
  readonly fresh?: boolean;
  /** Test seam: the installation key. Defaults to the invocation's installation ARI. */
  readonly installation?: string;
  /** Who asked: the trigger, resolver or consumer name, logged on the run it starts. Default `unknown`. */
  readonly source?: string;
  /** Test seam: the clock. */
  readonly now?: () => number;
  /** Test seam: where the `migrations_run` line goes. */
  readonly sink?: LogSink;
}

export const DEFAULT_WAIT_MS = 8_000;
/**
 * How long a page's first resolver waits for a lazy run before answering `pending`: under the UI's
 * 2 s "slow" message, so a fresh install shows "Setting up…" and polls instead of "Still loading"
 * for the whole run (BL-01, M2-GATE: a ~8 s run outlasted the 2 s slow timer, so it never showed).
 */
export const PAGE_WAIT_MS = 1_500;
export const DEFAULT_RETRY_AFTER_MS = 30_000;

interface Memo {
  done: Promise<MigrationState>;
  settled: MigrationState | null;
  failedAt: number | null;
}

const memos = new Map<string, Memo>();

/** `component` on every migration log line, so the gate's `grep -q 'migrationRunner'` finds the run (M2-GATE, owner decision). */
export const MIGRATION_COMPONENT = 'migrationRunner';

/** The invocation's installation; one shared key where there is no Forge runtime (tests, local tools). */
function currentInstallation(): string {
  try {
    return getAppContext().installationAri.toString();
  } catch {
    return 'no-runtime';
  }
}

const errorText = (err: unknown): string => (err instanceof Error ? `${err.name}: ${err.message}` : 'unknown error').slice(0, 300);

function start(options: EnsureOptions, now: () => number): Memo {
  const m: Memo = { done: Promise.resolve({ state: 'pending' }), settled: null, failedAt: null };
  const started = now();
  const trigger = options.source ?? 'unknown';
  m.done = (options.runner === undefined ? runMigrations() : runMigrations(options.runner)).then(
    (applied): MigrationState => {
      log('info', 'migrations_run', { state: 'ready', applied, ms: now() - started, trigger, component: MIGRATION_COMPONENT }, options.sink);
      return (m.settled = { state: 'ready', applied });
    },
    (err: unknown): MigrationState => {
      m.failedAt = now();
      m.settled = { state: 'error', error: errorText(err) };
      log('error', 'migrations_run', { state: 'error', code: err instanceof Error ? err.name : 'unknown', ms: m.failedAt - started, trigger, component: MIGRATION_COMPONENT }, options.sink);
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
  const key = options.installation ?? currentInstallation();
  let memo = memos.get(key);
  if (memo?.failedAt != null && now() - memo.failedAt >= retryAfter) memo = undefined;
  if (options.fresh === true && memo?.settled != null) memo = undefined;
  if (memo === undefined) {
    memo = start(options, now);
    memos.set(key, memo);
  }
  if (memo.settled !== null) return memo.settled;
  return Promise.race([memo.done, timeout(options.waitMs ?? DEFAULT_WAIT_MS)]);
}

/** Test seam: forget every memoised run. */
export function resetMigrateForTests(): void {
  memos.clear();
}
