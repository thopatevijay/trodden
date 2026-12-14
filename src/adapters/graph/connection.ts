import { forgeKvs, type KeyValueStore } from '../kvs/store';

/**
 * The Teamwork Graph connection ID (M0-06): Atlassian sends it to the `graph:connector` module's
 * `onConnectionChange` when a site admin connects (`action: "CREATED"`), and every `graph.*` call
 * needs it. It is kept in KVS under one key and dropped on `DELETED`; with none stored, publication
 * is `not_connected`.
 */
export const CONNECTION_KEY = 'twg:connection';

interface Stored {
  readonly connectionId: string | null;
  readonly at: number;
}

export async function getConnectionId(store: KeyValueStore = forgeKvs): Promise<string | null> {
  const v = await store.get<Partial<Stored>>(CONNECTION_KEY);
  return typeof v?.connectionId === 'string' && v.connectionId !== '' ? v.connectionId : null;
}

export type ConnectionChange = { readonly action: 'CREATED' | 'DELETED'; readonly connectionId: string };

/** The recorded payload shape (`fixtures/teamwork-graph/connection-change.*.json`), or null. */
export function connectionChangeOf(payload: unknown): ConnectionChange | null {
  if (typeof payload !== 'object' || payload === null) return null;
  const { action, connectionId } = payload as { action?: unknown; connectionId?: unknown };
  if ((action !== 'CREATED' && action !== 'DELETED') || typeof connectionId !== 'string' || connectionId === '') return null;
  return { action, connectionId };
}

/** CREATED stores the ID; DELETED clears it only if it is the stored one. Returns what is stored after. */
export async function applyConnectionChange(change: ConnectionChange, now: number, store: KeyValueStore = forgeKvs): Promise<string | null> {
  if (change.action === 'CREATED') {
    await store.set<Stored>(CONNECTION_KEY, { connectionId: change.connectionId, at: now });
    return change.connectionId;
  }
  const current = await getConnectionId(store);
  if (current !== change.connectionId) return current;
  await store.set<Stored>(CONNECTION_KEY, { connectionId: null, at: now });
  return null;
}
