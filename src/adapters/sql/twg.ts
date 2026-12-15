import { decodeStatus, encodeStatus, type TwgStatus } from '../../domain/delivery/status';
import type { ProcedureId } from '../../domain/ids';
import type { VersionSteps } from '../../domain/procedure/version';
import { execute, query, type ClientOptions } from './client';

/**
 * Teamwork Graph status on the version row (ADR-0025 amended, M3-06). Writing `twg_status` and
 * `twg_reason` is the one allowed `UPDATE` on `version`; everything else on the row stays append-only.
 * LIMITs are inline literals. The newest-version read is a plain key join to `version`, newest first,
 * keeping each procedure's first row (the shape getCurrent and #106 use): never a correlated subquery
 * inside `JOIN … ON` (Forge SQL: ER_UNKNOWN_ERROR, BL-01 7691606098), nor a derived MAX(n) table joined
 * back to `version` (Forge SQL lost current versions that way, BL-01 7700893272).
 */
export const TWG_SQL = {
  byId: 'SELECT id, procedure_id, n, steps_json, approved_by, approved_at, from_cases, twg_status, twg_reason FROM version WHERE id = ?',
  latestOf: 'SELECT id, n, twg_status, twg_reason FROM version WHERE procedure_id = ? ORDER BY n DESC LIMIT 1',
  set: 'UPDATE version SET twg_status = ?, twg_reason = ? WHERE id = ?',
  /** Retry: back to pending, unless it is already published. */
  retry: "UPDATE version SET twg_status = 'pending', twg_reason = NULL WHERE id = ? AND twg_status <> 'done'",
  /**
   * Every procedure's versions with their status, newest first (the sweep list); `latestForSweep` keeps each
   * procedure's first row and filters retired ones. A cut-off at the LIMIT drops whole procedures from the
   * tail, never a newest version, because each procedure's rows start with its newest.
   */
  latest:
    'SELECT v.id, v.procedure_id, v.n, v.approved_at, v.twg_status, v.twg_reason, p.project_id, p.retired_at FROM work_procedure p JOIN version v ON v.procedure_id = p.id ORDER BY p.id, v.n DESC LIMIT 2500',
} as const;

const num = (v: unknown): number => Number(v);
const strOrNull = (v: unknown): string | null => (typeof v === 'string' ? v : null);

export interface TwgVersion {
  readonly id: string;
  readonly procedureId: ProcedureId;
  readonly n: number;
  readonly steps: VersionSteps;
  readonly approvedBy: string;
  readonly approvedAt: number;
  readonly fromCases: number;
  readonly status: TwgStatus;
}

export async function twgVersion(id: string, client: ClientOptions = {}): Promise<TwgVersion | null> {
  type Row = { id: string; procedure_id: string; n: unknown; steps_json: unknown; approved_by: string; approved_at: unknown; from_cases: unknown; twg_status: unknown; twg_reason: unknown };
  const [r] = await query<Row>(TWG_SQL.byId, [id], client);
  if (r === undefined) return null;
  return {
    id: r.id,
    procedureId: r.procedure_id as ProcedureId,
    n: num(r.n),
    steps: (typeof r.steps_json === 'string' ? JSON.parse(r.steps_json) : r.steps_json) as VersionSteps,
    approvedBy: r.approved_by,
    approvedAt: num(r.approved_at),
    fromCases: num(r.from_cases),
    status: decodeStatus(String(r.twg_status), strOrNull(r.twg_reason)),
  };
}

export interface LatestRef {
  readonly id: string;
  readonly n: number;
  readonly status: TwgStatus;
}

/** The procedure's newest version (retired or not), or null before v1. */
export async function latestVersionRef(procedureId: ProcedureId, client: ClientOptions = {}): Promise<LatestRef | null> {
  const [r] = await query<{ id: string; n: unknown; twg_status: unknown; twg_reason: unknown }>(TWG_SQL.latestOf, [procedureId], client);
  return r === undefined ? null : { id: r.id, n: num(r.n), status: decodeStatus(String(r.twg_status), strOrNull(r.twg_reason)) };
}

export async function setTwgStatus(versionId: string, s: TwgStatus, client: ClientOptions = {}): Promise<void> {
  const c = encodeStatus(s);
  await execute(TWG_SQL.set, [c.status, c.reason, versionId], client);
}

/** Back to pending for a Retry; false when the version is already published (or gone). */
export async function markPending(versionId: string, client: ClientOptions = {}): Promise<boolean> {
  return (await execute(TWG_SQL.retry, [versionId], client)).affectedRows === 1;
}

/** Procedures swept at most (one row each). */
export const SWEEP_MAX = 500;

export interface SweepVersion {
  readonly versionId: string;
  readonly procedureId: ProcedureId;
  readonly projectId: string;
  readonly n: number;
  readonly status: TwgStatus;
}

/** Each procedure's newest version that agents follow (not retired after it), with its status. */
export async function latestForSweep(client: ClientOptions = {}): Promise<SweepVersion[]> {
  type Row = { id: string; procedure_id: string; n: unknown; approved_at: unknown; twg_status: unknown; twg_reason: unknown; project_id: unknown; retired_at: unknown };
  const rows = await query<Row>(TWG_SQL.latest, [], client);
  // Rows come newest version first within each procedure, so a procedure's first row is its newest.
  const newest = new Map<string, Row>();
  for (const r of rows) if (!newest.has(r.procedure_id)) newest.set(r.procedure_id, r);
  return [...newest.values()]
    .slice(0, SWEEP_MAX)
    .filter((r) => r.retired_at === null || r.retired_at === undefined || num(r.retired_at) < num(r.approved_at))
    .map((r) => ({ versionId: r.id, procedureId: r.procedure_id as ProcedureId, projectId: String(r.project_id), n: num(r.n), status: decodeStatus(String(r.twg_status), strOrNull(r.twg_reason)) }));
}
