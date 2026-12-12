import { randomUUID } from 'node:crypto';
import type { AuditKind } from '../../domain/audit';
import { execute, type ClientOptions } from './client';

/**
 * The append-only audit writer (ADR-0004, ADR-0006). One `INSERT IGNORE` on the UNIQUE `idem_key`:
 * a repeated event is a no-op, reported as `duplicate`. This module exports no way to change or
 * remove a row; the 90-day expiry of `agent_read` rows is M3-07's purge.
 */

/** IDs and counts only: no free text ever reaches the audit (ADR-0012, ADR-0026). */
export type AuditValue = number | boolean | null | string | readonly (number | string)[];
export type AuditData = Readonly<Record<string, AuditValue>>;

export interface AuditEntry {
  readonly kind: AuditKind;
  readonly idemKey: string;
  readonly actorAccountId: string;
  readonly procedureId?: string;
  readonly versionN?: number;
  readonly data: AuditData;
}

export type AuditResult = 'inserted' | 'duplicate';

/** An ID-shaped string: no spaces, no prose. */
const ID_LIKE = /^[A-Za-z0-9:_.-]{1,128}$/;

export class AuditDataError extends Error {
  constructor(readonly field: string) {
    super(`audit data field "${field}" must hold IDs or counts only`);
    this.name = 'AuditDataError';
  }
}

function checkData(data: AuditData): void {
  for (const [field, value] of Object.entries(data)) {
    const items = Array.isArray(value) ? (value as readonly unknown[]) : [value];
    for (const v of items) {
      const ok = v === null || typeof v === 'boolean' || (typeof v === 'number' && Number.isFinite(v)) || (typeof v === 'string' && ID_LIKE.test(v));
      if (!ok) throw new AuditDataError(field);
    }
  }
}

export const INSERT_AUDIT =
  'INSERT IGNORE INTO audit (id, idem_key, kind, procedure_id, version_n, actor_account_id, data_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)';

export interface AuditDeps extends ClientOptions {
  readonly now?: () => number;
  readonly newId?: () => string;
}

/** Appends one audit row; `duplicate` when the idempotency key is already recorded. */
export async function appendAudit(entry: AuditEntry, deps: AuditDeps = {}): Promise<AuditResult> {
  checkData(entry.data);
  const { now = Date.now, newId = randomUUID, ...client } = deps;
  const { affectedRows } = await execute(
    INSERT_AUDIT,
    [newId(), entry.idemKey, entry.kind, entry.procedureId ?? null, entry.versionN ?? null, entry.actorAccountId, JSON.stringify(entry.data), now()],
    client,
  );
  return affectedRows > 0 ? 'inserted' : 'duplicate';
}
