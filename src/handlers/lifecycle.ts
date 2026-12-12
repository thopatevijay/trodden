import { ensureMigrated } from '../adapters/sql/migrate';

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
 * A failure is logged and rethrown; the lazy path (`ensureMigrated` in resolvers) retries later.
 */
export async function handler(event: LifecycleEvent): Promise<void> {
  const started = Date.now();
  const trigger = event.eventType ?? 'unknown';
  const result = await ensureMigrated({ waitMs: LIFECYCLE_WAIT_MS });
  const ms = Date.now() - started;
  if (result.state === 'error') {
    console.error(JSON.stringify({ event: 'migrations_failed', error: result.error, ms, trigger }));
    throw new Error(`migrations failed: ${result.error}`);
  }
  const applied = result.state === 'ready' ? result.applied : null;
  console.log(JSON.stringify({ event: 'migrations', state: result.state, applied, ms, trigger, version: event.app?.version }));
}
