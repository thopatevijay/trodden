import { ERASED_ACCOUNT } from '../../domain/privacy/display';
import { EXPIRING_KIND } from '../../domain/privacy/retention';
import { execute, query, sqlLimit, type ClientOptions } from './client';

/**
 * Privacy writes (ADR-0026). **The only module allowed to UPDATE or DELETE `audit` rows** and to
 * rewrite `version.approved_by`: the 90-day `agent_read` expiry and the account-ID purge for closed
 * Atlassian accounts are the documented exceptions to append-only (ADR-0026 note, M3-07).
 * `privacy.test.ts` fails if any other file in `src/` changes or removes audit rows.
 *
 * Every statement is idempotent: a re-run matches nothing and changes nothing.
 */

/** Rows deleted per retention batch: small enough to stay well inside Forge SQL's time budget. */
export const RETENTION_BATCH = 500;

/** Largest page either privacy read asks for. */
export const PRIVACY_LIMIT_MAX = 1_000;

export const SELECT_EXPIRED = (limit: number): string => `SELECT id FROM audit WHERE kind = '${EXPIRING_KIND}' AND created_at < ? ORDER BY created_at ${sqlLimit(limit, PRIVACY_LIMIT_MAX)}`;

/** Deletes one batch of expired `agent_read` rows; returns how many were removed. */
export async function deleteExpiredBatch(cutoff: number, limit: number = RETENTION_BATCH, client: ClientOptions = {}): Promise<number> {
  const ids = (await query<{ id: string }>(SELECT_EXPIRED(limit), [cutoff], client)).map((r) => r.id);
  if (ids.length === 0) return 0;
  const marks = ids.map(() => '?').join(', ');
  // The kind and age are re-checked in the DELETE, so a stale id list can never remove another row.
  const { affectedRows } = await execute(`DELETE FROM audit WHERE id IN (${marks}) AND kind = '${EXPIRING_KIND}' AND created_at < ?`, [...ids, cutoff], client);
  return affectedRows;
}

/**
 * Every column that holds an Atlassian account ID (ADR-0026: account IDs only, never emails or
 * names). The personal-data report lists the IDs found here, and the purge rewrites each to `erased`.
 */
export const ACCOUNT_COLUMNS: readonly { readonly table: string; readonly column: string; readonly at: string }[] = [
  { table: 'work_procedure', column: 'owner_account_id', at: 'created_at' },
  { table: 'work_procedure', column: 'created_by', at: 'created_at' },
  { table: 'run', column: 'started_by', at: 'updated_at' },
  { table: 'version', column: 'approved_by', at: 'approved_at' },
  { table: 'drift_alert', column: 'resolved_by', at: 'resolved_at' },
  { table: 'audit', column: 'actor_account_id', at: 'created_at' },
];

const ACCOUNTS_UNION = ACCOUNT_COLUMNS.map(
  (c) => `SELECT ${c.column} AS account_id, ${c.at} AS at FROM ${c.table} WHERE ${c.column} IS NOT NULL`,
).join(' UNION ALL ');

/** Stored account IDs after `cursor`, in order, with the latest time data about each was written. */
export const SELECT_ACCOUNTS = (limit: number): string => `SELECT account_id, MAX(at) AS updated_at FROM (${ACCOUNTS_UNION}) AS accounts WHERE account_id <> '${ERASED_ACCOUNT}' AND account_id > ? GROUP BY account_id ORDER BY account_id ${sqlLimit(limit, PRIVACY_LIMIT_MAX)}`;

export interface StoredAccount {
  readonly accountId: string;
  /** Epoch ms of the latest write of data about this account. */
  readonly updatedAt: number;
}

export async function listStoredAccounts(cursor: string, limit: number, client: ClientOptions = {}): Promise<StoredAccount[]> {
  const rows = await query<{ account_id: string; updated_at: number | string | null }>(SELECT_ACCOUNTS(limit), [cursor], client);
  return rows.map((r) => ({ accountId: r.account_id, updatedAt: Number(r.updated_at ?? 0) }));
}

/**
 * Erases closed accounts: their `agent_read` rows are deleted, and every other stored copy of their
 * ID becomes `erased`. One statement per table and column per batch; a re-run changes nothing.
 * Returns the affected row count per statement, in order.
 */
export async function eraseAccounts(accountIds: readonly string[], client: ClientOptions = {}): Promise<number[]> {
  const ids = [...new Set(accountIds)].filter((id) => id !== ERASED_ACCOUNT && id !== '');
  if (ids.length === 0) return [];
  const marks = ids.map(() => '?').join(', ');
  const counts: number[] = [];
  const del = await execute(`DELETE FROM audit WHERE kind = '${EXPIRING_KIND}' AND actor_account_id IN (${marks})`, ids, client);
  counts.push(del.affectedRows);
  for (const c of ACCOUNT_COLUMNS) {
    const res = await execute(`UPDATE ${c.table} SET ${c.column} = '${ERASED_ACCOUNT}' WHERE ${c.column} IN (${marks})`, ids, client);
    counts.push(res.affectedRows);
  }
  return counts;
}
