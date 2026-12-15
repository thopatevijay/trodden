/**
 * Audit kinds and idempotency-key builders (ADR-0004, ADR-0006). Pure: the same event always builds
 * the same key, so a retried write is a no-op on the UNIQUE `audit.idem_key` (VARCHAR(191)).
 */

export const AUDIT_KINDS = ['approval', 'drift_decision', 'publication', 'agent_read', 'owner', 'retire', 'sop_decision', 'suggestion_decision'] as const;
export type AuditKind = (typeof AUDIT_KINDS)[number];

/** `audit.idem_key` is VARCHAR(191). */
export const IDEM_KEY_MAX = 191;

function key(kind: AuditKind, ...parts: readonly (string | number)[]): string {
  const k = [kind, ...parts.map(String)].join(':');
  if (k.length > IDEM_KEY_MAX) throw new RangeError(`idempotency key longer than ${IDEM_KEY_MAX}: ${k.slice(0, 40)}…`);
  return k;
}

/** The minute an epoch-ms time falls in (owner and retire keys). */
export function minuteBucket(epochMs: number): number {
  return Math.floor(epochMs / 60_000);
}

/** The second an epoch-ms time falls in: retries of one agent read within a second share a key. */
export function secondBucket(epochMs: number): number {
  return Math.floor(epochMs / 1_000);
}

/** The surfaces an agent reads a procedure through (ADR-0009). */
export const AGENT_SURFACES = ['action', 'mcp', 'skill_md'] as const;
export type AgentSurface = (typeof AGENT_SURFACES)[number];

/**
 * One `agent_read` row per surface, reader, subject (the issue ID, else the procedure ID) and second
 * (M2-09): `read:<surface>:<accountId>:<issueId|procedureId>:<epochSecond>`.
 */
export function agentReadKey(surface: AgentSurface, accountId: string, subjectId: string, epochSecond: number): string {
  const k = ['read', surface, accountId, subjectId, String(epochSecond)].join(':');
  if (k.length > IDEM_KEY_MAX) throw new RangeError(`idempotency key longer than ${IDEM_KEY_MAX}: ${k.slice(0, 40)}…`);
  return k;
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
