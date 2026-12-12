import { runMigrations } from './migrations';

/**
 * The lazy migration path (ADR-0023): every resolver and consumer that touches SQL awaits this first.
 * It runs the migrations at most once per invocation (module-level promise cache); a failure clears
 * the cache, so the next call retries instead of replaying the rejection.
 */
let pending: Promise<string[]> | undefined;

export function ensureMigrated(): Promise<string[]> {
  pending ??= runMigrations().catch((err: unknown) => {
    pending = undefined;
    throw err;
  });
  return pending;
}

/** Test seam: forget the cached run. */
export function resetEnsureMigratedForTests(): void {
  pending = undefined;
}
