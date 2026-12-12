import { runMigrations, type Runner } from './migrations';

/**
 * The one migration entry point (ADR-0023). The lifecycle trigger calls it on install and on major
 * upgrades; every resolver and consumer that touches SQL calls it first, because a resolver can run
 * before the lifecycle event finishes and `upgraded:app` fires on major versions only.
 *
 * `migrationRunner.run()` starts at most once per invocation: the run is memoised at module level and
 * every caller awaits the same promise. A failure is kept for `retryAfterMs` (longer than a 25 s
 * resolver) before a later call may retry, so a warm container does not keep a failure forever.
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
  /** Test seam: the clock. */
  readonly now?: () => number;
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

function start(runner: Runner | undefined, now: () => number): Memo {
  const m: Memo = { done: Promise.resolve({ state: 'pending' }), settled: null, failedAt: null };
  m.done = (runner === undefined ? runMigrations() : runMigrations(runner)).then(
    (applied): MigrationState => (m.settled = { state: 'ready', applied }),
    (err: unknown): MigrationState => {
      m.failedAt = now();
      return (m.settled = { state: 'error', error: errorText(err) });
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
  memo ??= start(options.runner, now);
  if (memo.settled !== null) return memo.settled;
  return Promise.race([memo.done, timeout(options.waitMs ?? DEFAULT_WAIT_MS)]);
}

/** Test seam: forget the memoised run. */
export function resetMigrateForTests(): void {
  memo = null;
}
