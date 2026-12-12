/**
 * Retention (ADR-0026): `agent_read` audit rows expire after 90 days; nothing else does. Pure: the
 * SQL that applies this lives in `src/adapters/sql/privacy.ts`, the only module allowed to delete
 * from `audit`.
 */
import type { AuditKind } from '../audit';

export const RETENTION_DAYS = 90;
export const DAY_MS = 86_400_000;
/** The only audit kind that expires. Approvals, drift decisions and publications are kept. */
export const EXPIRING_KIND: AuditKind = 'agent_read';

/** Rows created strictly before this epoch-ms time are expired. */
export function retentionCutoff(now: number): number {
  return now - RETENTION_DAYS * DAY_MS;
}

/** The selection rule: an `agent_read` row older than 90 days. */
export function isExpired(row: { readonly kind: string; readonly createdAt: number }, now: number): boolean {
  return row.kind === EXPIRING_KIND && row.createdAt < retentionCutoff(now);
}
