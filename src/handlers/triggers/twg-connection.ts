import { applyConnectionChange, connectionChangeOf } from '../../adapters/graph/connection';
import { forgeKvs, type KeyValueStore } from '../../adapters/kvs/store';
import type { ClientOptions } from '../../adapters/sql/client';
import { ensureMigrated } from '../../adapters/sql/migrate';
import { latestForSweep } from '../../adapters/sql/twg';
import { jsonLog } from '../consumers/pipeline';
import { pushPublications } from '../consumers/twg-publish';

/**
 * The `graph:connector` module's `onConnectionChange` (M0-06 payload, M3-06). CREATED stores the
 * connection ID and enqueues every current version that isn't published yet (pending, failed, not
 * connected), so a site admin's Connect publishes without waiting for the hourly sweep. DELETED drops
 * the ID: Atlassian deletes the connector's data itself on disconnect.
 */
export interface ConnectionDeps {
  readonly store: KeyValueStore;
  readonly client?: ClientOptions;
  readonly push: (versionIds: readonly string[]) => Promise<void>;
  readonly now?: () => number;
  readonly log?: (line: Record<string, unknown>) => void;
}

export async function connectionChanged(payload: unknown, deps: ConnectionDeps): Promise<'stored' | 'cleared' | 'ignored'> {
  const { client = {}, now = Date.now, log = jsonLog } = deps;
  const change = connectionChangeOf(payload);
  if (change === null) {
    log({ event: 'twg_connection', outcome: 'ignored' });
    return 'ignored';
  }
  await applyConnectionChange(change, now(), deps.store);
  if (change.action === 'DELETED') {
    log({ event: 'twg_connection', action: 'DELETED', outcome: 'cleared' });
    return 'cleared';
  }
  const due = (await latestForSweep(client)).filter((v) => v.status.kind === 'pending' || v.status.kind === 'failed' || v.status.kind === 'not_connected').map((v) => v.versionId);
  if (due.length > 0) await deps.push(due);
  log({ event: 'twg_connection', action: 'CREATED', outcome: 'stored', enqueued: due.length });
  return 'stored';
}

/** Forge function for `graph:connector` `datasource.onConnectionChange`: `(payload, context)`. */
export async function handler(payload: unknown): Promise<void> {
  const migrated = await ensureMigrated({ waitMs: 20_000, source: 'twg-connection' });
  if (migrated.state !== 'ready') throw new Error(`migrations not ready: ${migrated.state}`);
  await connectionChanged(payload, { store: forgeKvs, push: (ids) => pushPublications(ids) });
}
