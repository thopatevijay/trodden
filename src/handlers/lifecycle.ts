import { ensureMigrated } from '../adapters/sql/migrate';
import { log } from '../adapters/log';

/** The fields of the Forge lifecycle payloads this handler reads (avi:forge:installed:app / upgraded:app). */
interface LifecycleEvent {
  readonly eventType?: string;
  readonly app?: { readonly version?: string };
}

/** Lifecycle triggers may wait longer than a resolver before answering. */
export const LIFECYCLE_WAIT_MS = 20_000;

/**
 * Trigger for app installed and upgraded (ADR-0023): applies pending migrations before any resolver
 * needs them, and logs one JSON line `{"event":"migrations","state":…,"applied":[…],"ms":…}`.
 * It always runs the runner (`fresh`), never a warm container's earlier answer (BL-01, M2-04).
 * A failure is logged and rethrown; the lazy path (`ensureMigrated` in resolvers) retries later.
 */
export async function handler(event: LifecycleEvent): Promise<void> {
  const started = Date.now();
  const trigger = event.eventType ?? 'unknown';
  const result = await ensureMigrated({ waitMs: LIFECYCLE_WAIT_MS, source: trigger, fresh: true });
  const ms = Date.now() - started;
  if (result.state === 'error') {
    log('error', 'migrations_failed', { code: result.error, ms, trigger });
    throw new Error(`migrations failed: ${result.error}`);
  }
  const applied = result.state === 'ready' ? result.applied : null;
  log('info', 'migrations', { state: result.state, applied, ms, trigger, version: event.app?.version });
}
