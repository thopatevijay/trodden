import { getConnectionId } from '../../adapters/graph/connection';
import { forgeKvs, type KeyValueStore } from '../../adapters/kvs/store';
import { consoleSink, logLine, type LogSink } from '../../adapters/log';
import type { ClientOptions } from '../../adapters/sql/client';
import { ensureMigrated, type MigrationState } from '../../adapters/sql/migrate';
import { latestForSweep, markPending, publicationCounts, type PublicationCounts } from '../../adapters/sql/twg';
import { pushPublications } from '../consumers/twg-publish';

/**
 * The admin page's Teamwork Graph block (M4-08, docs/design/screens/admin.md): `twg.status` and
 * `twg.retryAll`, both guarded `site_admin` in the resolver map (ADR-0011). Neither calls Jira or
 * Teamwork Graph: the connection state is the stored connection ID (KVS), the counts are one SQL
 * read, and Retry all only enqueues `{ versionId }` for the `twg-publish` consumer (ADR-0005), the
 * same two steps as M3-06's per-version `twg.retry` (`markPending`, then the queue).
 */

export type TwgConnection = 'connected' | 'not_connected';

export type TwgAdminStatus =
  | { readonly state: 'setting_up' }
  | { readonly state: 'error'; readonly reason: 'setup' }
  | { readonly state: 'ready'; readonly connection: TwgConnection; readonly counts: PublicationCounts };

export type RetryAllOutcome =
  | { readonly ok: true; readonly queued: number }
  | { readonly ok: false; readonly error: 'not_connected' | 'setup' };

/** A repeat Retry all inside this window enqueues nothing: the first click's messages are still queued. */
export const RETRY_ALL_WINDOW_MS = 2 * 60 * 1000;
export const RETRY_ALL_KEY = 'twg:retryAll';

export interface TwgAdminDeps {
  readonly migrated: () => Promise<MigrationState>;
  readonly store: KeyValueStore;
  readonly client?: ClientOptions;
  /** The `twg-publish` queue: bodies carry only `{ versionId }`. */
  readonly push: (versionIds: readonly string[]) => Promise<void>;
  readonly now: () => number;
  readonly log?: LogSink;
}

export function forgeTwgAdminDeps(): TwgAdminDeps {
  return { migrated: () => ensureMigrated({ source: 'twg.status' }), store: forgeKvs, push: (ids) => pushPublications(ids), now: Date.now };
}

const connectionOf = async (store: KeyValueStore): Promise<TwgConnection> => ((await getConnectionId(store)) === null ? 'not_connected' : 'connected');

export async function twgStatus(deps: TwgAdminDeps): Promise<TwgAdminStatus> {
  const m = await deps.migrated();
  if (m.state === 'pending') return { state: 'setting_up' };
  if (m.state === 'error') return { state: 'error', reason: 'setup' };
  const [connection, counts] = await Promise.all([connectionOf(deps.store), publicationCounts(deps.client)]);
  return { state: 'ready', connection, counts };
}

interface RetryMark {
  readonly at: number;
  readonly versionIds: readonly string[];
}

/**
 * Enqueues every current version that is pending or failed (`not_connected` and `unpublishable`
 * included: the consumer re-checks the audience). Refuses when not connected. A repeat inside
 * `RETRY_ALL_WINDOW_MS` enqueues nothing; past it, a version still due is enqueued again, and the
 * consumer's upsert by externalId (the procedure ID, ADR-0006) keeps one document.
 */
export async function twgRetryAll(deps: TwgAdminDeps): Promise<RetryAllOutcome> {
  const m = await deps.migrated();
  if (m.state !== 'ready') return { ok: false, error: 'setup' };
  if ((await connectionOf(deps.store)) === 'not_connected') return { ok: false, error: 'not_connected' };
  const now = deps.now();
  const last = await deps.store.get<Partial<RetryMark>>(RETRY_ALL_KEY);
  if (typeof last?.at === 'number' && now - last.at < RETRY_ALL_WINDOW_MS) return { ok: true, queued: Array.isArray(last.versionIds) ? last.versionIds.length : 0 };
  const due = (await latestForSweep(deps.client)).filter((v) => v.status.kind !== 'done' && v.status.kind !== 'retired').map((v) => v.versionId);
  for (const id of due) await markPending(id, deps.client);
  if (due.length > 0) await deps.push(due);
  await deps.store.set<RetryMark>(RETRY_ALL_KEY, { at: now, versionIds: due });
  (deps.log ?? consoleSink)(logLine('info', 'twg_retry_all', { enqueued: due.length }));
  return { ok: true, queued: due.length };
}
