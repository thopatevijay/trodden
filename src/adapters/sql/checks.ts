import { randomUUID } from 'node:crypto';
import { rateFromCounts, type ConformanceRate, type Deviation, type Verdict } from '../../domain/conformance';
import type { ActivityId, ProcedureId } from '../../domain/ids';
import { execute, query, sqlLimit, SqlError, type ClientOptions, type SqlValue } from './client';

/**
 * Conformance checks (ADR-0004, ADR-0006): append-only rows, one per (issue, resolution, version).
 * A check is written by one guarded `INSERT … SELECT … WHERE NOT EXISTS`; the UNIQUE key backstops a
 * race (ER_DUP_ENTRY → `duplicate`). This module has no statement that changes or removes a check.
 */

export const SQL = {
  insert:
    'INSERT INTO conformance_check (id, issue_id, resolved_at, version_n, procedure_id, verdict, deviations_json, created_at) SELECT ?, ?, ?, ?, ?, ?, ?, ? FROM DUAL WHERE NOT EXISTS (SELECT 1 FROM conformance_check WHERE issue_id = ? AND resolved_at = ? AND version_n = ?)',
  byVersion: (limit: number): string =>
    `SELECT issue_id, resolved_at, verdict, deviations_json, created_at FROM conformance_check WHERE procedure_id = ? AND version_n = ? ORDER BY resolved_at ASC, issue_id ASC ${sqlLimit(limit, BY_VERSION_MAX)}`,
  /** The newest checks of a version (drift windows need only the last N per key). */
  recent: (limit: number): string =>
    `SELECT issue_id, resolved_at, verdict, deviations_json, created_at FROM conformance_check WHERE procedure_id = ? AND version_n = ? ORDER BY resolved_at DESC, issue_id DESC ${sqlLimit(limit, RECENT_MAX)}`,
  verdicts: 'SELECT verdict, COUNT(*) AS c FROM conformance_check WHERE procedure_id = ? AND version_n = ? GROUP BY verdict',
  workflowChanged:
    "SELECT issue_id, deviations_json, created_at FROM conformance_check WHERE procedure_id = ? AND version_n = ? AND verdict = 'workflow_changed' ORDER BY created_at ASC LIMIT 200",
  /** `IN (…)` placeholders are appended per call (at most `CHECKED_BATCH`). */
  checkedPrefix: 'SELECT issue_id, resolved_at FROM conformance_check WHERE procedure_id = ? AND version_n = ? AND issue_id IN ',
} as const;

/** Issue IDs per `checked()` statement. */
export const CHECKED_BATCH = 100;
export const BY_VERSION_MAX = 1_000;
/** Checks read for drift: far more than any window (N ≤ 50) needs. */
export const RECENT_MAX = 500;

/** `deviations_json`: IDs and keys only, never issue text (ADR-0012). */
export interface CheckDetail {
  readonly deviations: readonly Deviation[];
  readonly unknownActivities: readonly ActivityId[];
}

export interface CheckInput {
  readonly issueId: string;
  readonly resolvedAt: number;
  readonly versionN: number;
  readonly procedureId: ProcedureId;
  readonly verdict: Verdict;
  readonly detail: CheckDetail;
  readonly createdAt: number;
}

export type CheckWrite = 'inserted' | 'duplicate';

export async function insertCheck(c: CheckInput, client: ClientOptions = {}, newId: () => string = randomUUID): Promise<CheckWrite> {
  const params: SqlValue[] = [newId(), c.issueId, c.resolvedAt, c.versionN, c.procedureId, c.verdict, JSON.stringify(c.detail), c.createdAt, c.issueId, c.resolvedAt, c.versionN];
  try {
    return (await execute(SQL.insert, params, client)).affectedRows === 1 ? 'inserted' : 'duplicate';
  } catch (err: unknown) {
    if (err instanceof SqlError && err.code === 'ER_DUP_ENTRY') return 'duplicate';
    throw err;
  }
}

export interface CheckRow {
  readonly issueId: string;
  readonly resolvedAt: number;
  readonly verdict: Verdict;
  readonly detail: CheckDetail;
  readonly createdAt: number;
}

const parseDetail = (raw: unknown): CheckDetail => {
  const d = (typeof raw === 'string' ? JSON.parse(raw) : raw) as Partial<CheckDetail> | null;
  return { deviations: d?.deviations ?? [], unknownActivities: d?.unknownActivities ?? [] };
};

/** The checks of one version in resolved order (oldest first), at most `limit`: M3-04's drift window input. */
export async function checksByVersion(procedureId: ProcedureId, versionN: number, client: ClientOptions = {}, limit = BY_VERSION_MAX): Promise<CheckRow[]> {
  const rows = await query<{ issue_id: unknown; resolved_at: unknown; verdict: string; deviations_json: unknown; created_at: unknown }>(SQL.byVersion(limit), [procedureId, versionN], client);
  return rows.map((r) => ({ issueId: String(r.issue_id), resolvedAt: Number(r.resolved_at), verdict: r.verdict as Verdict, detail: parseDetail(r.deviations_json), createdAt: Number(r.created_at) }));
}

/** The newest `limit` checks of one version, returned oldest first. */
export async function recentChecks(procedureId: ProcedureId, versionN: number, client: ClientOptions = {}, limit = RECENT_MAX): Promise<CheckRow[]> {
  const rows = await query<{ issue_id: unknown; resolved_at: unknown; verdict: string; deviations_json: unknown; created_at: unknown }>(SQL.recent(limit), [procedureId, versionN], client);
  return rows.map((r) => ({ issueId: String(r.issue_id), resolvedAt: Number(r.resolved_at), verdict: r.verdict as Verdict, detail: parseDetail(r.deviations_json), createdAt: Number(r.created_at) })).reverse();
}

/** The version's conformance rate, `workflow_changed` excluded. */
export async function versionRate(procedureId: ProcedureId, versionN: number, client: ClientOptions = {}): Promise<ConformanceRate> {
  const rows = await query<{ verdict: string; c: unknown }>(SQL.verdicts, [procedureId, versionN], client);
  return rateFromCounts(Object.fromEntries(rows.map((r) => [r.verdict, Number(r.c)])));
}

export interface WorkflowChange {
  /** Unknown activity IDs across the version's `workflow_changed` checks, sorted. */
  readonly unknownActivities: readonly ActivityId[];
  /** When the first such check was written. */
  readonly firstSeenAt: number;
  readonly checks: number;
  /** The issues of those checks (the cases not compared), oldest first, distinct. */
  readonly issueIds: readonly string[];
}

/** "Workflow changed since vN" for M3-04's banner, or null when no check saw an unknown status. */
export async function openWorkflowChange(procedureId: ProcedureId, versionN: number, client: ClientOptions = {}): Promise<WorkflowChange | null> {
  const rows = await query<{ issue_id: unknown; deviations_json: unknown; created_at: unknown }>(SQL.workflowChanged, [procedureId, versionN], client);
  const [first] = rows;
  if (first === undefined) return null;
  const unknown = new Set<string>(rows.flatMap((r) => parseDetail(r.deviations_json).unknownActivities));
  const issueIds = [...new Set(rows.map((r) => String(r.issue_id)))];
  return { unknownActivities: ([...unknown] as ActivityId[]).sort(), firstSeenAt: Number(first.created_at), checks: rows.length, issueIds };
}

/** `<issueId>:<resolvedAt>` of the given issues that already have a check for the version. */
export async function checkedResolutions(procedureId: ProcedureId, versionN: number, issueIds: readonly string[], client: ClientOptions = {}): Promise<Set<string>> {
  const out = new Set<string>();
  for (let i = 0; i < issueIds.length; i += CHECKED_BATCH) {
    const batch = issueIds.slice(i, i + CHECKED_BATCH);
    const statement = `${SQL.checkedPrefix}(${batch.map(() => '?').join(', ')})`;
    for (const r of await query<{ issue_id: unknown; resolved_at: unknown }>(statement, [procedureId, versionN, ...batch], client)) out.add(`${String(r.issue_id)}:${Number(r.resolved_at)}`);
  }
  return out;
}
