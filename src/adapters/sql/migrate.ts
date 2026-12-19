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
 * database (BL-01, M2-04). The install/upgrade trigger passes `fresh` and always runs the runner.
 *
 * Concurrent first calls can race (BL-01 7778554576; M4-GATE #51: three containers at once). When the
 * runner rejects, the run backs off (`retryWaitMs()`, exponential with jitter) and runs the idempotent
 * runner again, resuming from the steps already recorded, for at most `RUN_ATTEMPTS` attempts and never
 * starting one after `RUN_BUDGET_MS`. A run that needed retries logs one `warn` line (`state=retried`,
 * the first error's code, `attempt`), never an `error`. Only an exhausted loop is an `error`, kept for
 * `retryAfterMs` before a later call may retry, so a warm container does not keep a failure forever
 * (ADR-0023, amendments 2026-12-17 and 2026-12-19).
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
  /** Test seam: the wait before retry `attempt` (1-based). Default `retryWaitMs(Math.random, attempt)`. */
  readonly retryWaitMs?: number | ((attempt: number) => number);
  /** Test seam: no attempt starts later than this after the run started. Default `RUN_BUDGET_MS`. */
  readonly budgetMs?: number;
}

export const DEFAULT_WAIT_MS = 8_000;
/**
 * How long a page's first resolver waits for a lazy run before answering `pending`: under the UI's
 * 2 s "slow" message, so a fresh install shows "Setting up…" and polls instead of "Still loading"
 * for the whole run (BL-01, M2-GATE: a ~8 s run outlasted the 2 s slow timer, so it never showed).
 */
export const PAGE_WAIT_MS = 1_500;
export const DEFAULT_RETRY_AFTER_MS = 30_000;
/** The first retry waits 0.5 to 1.5 s; each later one doubles that range, and no wait exceeds 4 s (ADR-0023, 2026-12-19). */
export const RETRY_WAIT_MIN_MS = 500;
export const RETRY_WAIT_MAX_MS = 4_000;
/** At most this many runs of the runner per settled run: the first and up to seven retries. */
export const RUN_ATTEMPTS = 8;
/** No attempt starts later than this after the run started: with a 7 s run it still settles inside a 25 s resolver. */
export const RUN_BUDGET_MS = 15_000;

/**
 * The wait before retry `attempt` (1-based): uniform jitter in [0.5 s, 1.5 s] x 2^(attempt-1), capped at
 * `RETRY_WAIT_MAX_MS`, so concurrent runners spread out and one soon runs alone.
 */
export function retryWaitMs(random: () => number = Math.random, attempt = 1): number {
  const base = RETRY_WAIT_MIN_MS * 2 ** (Math.min(Math.max(1, Math.floor(attempt)), 8) - 1);
  const r = random();
  const jitter = Number.isFinite(r) ? Math.min(1, Math.max(0, r)) : 1;
  return Math.min(RETRY_WAIT_MAX_MS, base + jitter * 2 * base);
}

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

const errorCode = (err: unknown): string => (err instanceof Error ? err.name : 'unknown');

const field = (o: unknown, k: string): unknown => (typeof o === 'object' && o !== null && k in o ? (o as Record<string, unknown>)[k] : undefined);

/**
 * The allow-listed facts of a runner error: the step it failed on, the Forge SQL API code, the database's
 * own code when reported, the HTTP status. Every `@forge/sql` error's name is `ForgeSQLError`, so `code`
 * alone cannot tell a collision from anything else (M4-GATE #51). IDs and codes only, never message text.
 */
export function errorDetail(err: unknown): Record<string, unknown> {
  const api = field(err, 'cause') ?? err;
  return {
    migration: field(err, 'migrationName'),
    sqlCode: field(api, 'code'),
    dbCode: field(field(field(api, 'context'), 'debug'), 'code'),
    httpStatus: field(field(api, 'responseDetails'), 'status'),
  };
}

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

function waitBefore(options: EnsureOptions, attempt: number): number {
  const w = options.retryWaitMs;
  if (w === undefined) return retryWaitMs(Math.random, attempt);
  const ms = typeof w === 'number' ? w : w(attempt);
  return Math.min(RETRY_WAIT_MAX_MS, Math.max(0, Number.isFinite(ms) ? ms : RETRY_WAIT_MAX_MS));
}

function start(options: EnsureOptions, now: () => number): Memo {
  const m: Memo = { done: Promise.resolve({ state: 'pending' }), settled: null, failedAt: null };
  const started = now();
  const budget = options.budgetMs ?? RUN_BUDGET_MS;
  const fields = { trigger: options.source ?? 'unknown', component: MIGRATION_COMPONENT };
  const run = (): Promise<string[]> => (options.runner === undefined ? runMigrations() : runMigrations(options.runner));
  const loop = async (): Promise<MigrationState> => {
    let first: unknown = null;
    for (let attempt = 1; ; attempt += 1) {
      try {
        const applied = await run();
        const ms = now() - started;
        if (attempt === 1) log('info', 'migrations_run', { state: 'ready', applied, ms, ...fields }, options.sink);
        else log('warn', 'migrations_run', { state: 'retried', code: errorCode(first), attempt, applied, ms, ...errorDetail(first), ...fields }, options.sink);
        return (m.settled = { state: 'ready', applied });
      } catch (err: unknown) {
        if (attempt === 1) first = err;
        const left = budget - (now() - started);
        if (attempt >= RUN_ATTEMPTS || left <= 0) {
          m.failedAt = now();
          m.settled = { state: 'error', error: errorText(err) };
          log('error', 'migrations_run', { state: 'error', code: errorCode(err), attempt, ms: m.failedAt - started, ...errorDetail(err), ...fields }, options.sink);
          return m.settled;
        }
        // The last wait is cut to the budget: the runners together finish soon after a lone run would.
        await sleep(Math.min(waitBefore(options, attempt), left));
      }
    }
  };
  m.done = loop();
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
