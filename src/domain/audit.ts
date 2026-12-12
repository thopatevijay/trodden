/**
 * Audit kinds and idempotency-key builders (ADR-0004, ADR-0006). Pure: the same event always builds
 * the same key, so a retried write is a no-op on the UNIQUE `audit.idem_key` (VARCHAR(191)).
 */

export const AUDIT_KINDS = ['approval', 'drift_decision', 'publication', 'agent_read', 'owner', 'retire'] as const;
export type AuditKind = (typeof AUDIT_KINDS)[number];

/** `audit.idem_key` is VARCHAR(191). */
export const IDEM_KEY_MAX = 191;

function key(kind: AuditKind, ...parts: readonly (string | number)[]): string {
  const k = [kind, ...parts.map(String)].join(':');
  if (k.length > IDEM_KEY_MAX) throw new RangeError(`idempotency key longer than ${IDEM_KEY_MAX}: ${k.slice(0, 40)}…`);
  return k;
}

/** The minute an epoch-ms time falls in: agent reads are recorded at most once a minute per reader. */
export function minuteBucket(epochMs: number): number {
  return Math.floor(epochMs / 60_000);
}

/** One `agent_read` row per version, reader and minute (M2-09). */
export function agentReadKey(versionId: string, accountId: string, bucket: number): string {
  return key('agent_read', versionId, accountId, bucket);
}

/** One approval per procedure version (the version row is the approval; this is its audit twin). */
export function approvalKey(procedureId: string, versionN: number): string {
  return key('approval', procedureId, versionN);
}

/** One decision per drift alert. */
export function driftDecisionKey(alertId: string): string {
  return key('drift_decision', alertId);
}

/** One publication per procedure version. */
export function publicationKey(procedureId: string, versionN: number): string {
  return key('publication', procedureId, versionN);
}

/** One owner assignment per procedure, account and minute (M2-08: `owner:<procedureId>:<accountId>:<minute>`). */
export function ownerKey(procedureId: string, accountId: string, bucket: number): string {
  return key('owner', procedureId, accountId, bucket);
}

/** One retirement per procedure and minute (M2-08). */
export function retireKey(procedureId: string, bucket: number): string {
  return key('retire', procedureId, bucket);
}
