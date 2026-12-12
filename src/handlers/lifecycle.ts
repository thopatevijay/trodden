import { ensureMigrated } from '../adapters/sql/ensureMigrated';

/** The fields of the Forge lifecycle payloads this handler reads (avi:forge:installed:app / upgraded:app). */
interface LifecycleEvent {
  readonly eventType?: string;
  readonly app?: { readonly version?: string };
}

/**
 * Trigger for app installed and upgraded (ADR-0023): applies pending migrations before any resolver
 * needs them, and logs one JSON line `{"event":"migrations","applied":[…],"ms":…}`.
 * A failure is logged and rethrown; the lazy path (ensureMigrated) retries on first use.
 */
export async function handler(event: LifecycleEvent): Promise<void> {
  const started = Date.now();
  const trigger = event.eventType ?? 'unknown';
  try {
    const applied = await ensureMigrated();
    console.log(JSON.stringify({ event: 'migrations', applied, ms: Date.now() - started, trigger, version: event.app?.version }));
  } catch (err: unknown) {
    const error = err instanceof Error ? `${err.name}: ${err.message}`.slice(0, 300) : 'unknown';
    console.error(JSON.stringify({ event: 'migrations_failed', error, ms: Date.now() - started, trigger }));
    throw err;
  }
}
