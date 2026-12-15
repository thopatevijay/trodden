import { randomUUID } from 'node:crypto';
import type { ProcedureId, ProjectId } from '../../domain/ids';
import type { VersionSteps } from '../../domain/procedure/version';
import { execute, query, SqlError, type ClientOptions } from './client';

/**
 * Versions and procedure ownership (ADR-0004). A version row is append-only and **is** the approval
 * record: approving is exactly one guarded `INSERT … SELECT`, proven on Forge SQL by the recordings in
 * fixtures/sql (1 row inserted; 0 rows on a stale `base_n`; a UNIQUE race raises ER_DUP_ENTRY). The
 * current version is derived as max(n), never stored as a pointer. No transactions anywhere.
 */

export const SQL = {
  /** Inserts v(base_n + 1) only while max(n) is still `base_n`; UNIQUE (procedure_id, n) backstops a race. */
  approve:
    'INSERT INTO version (id, procedure_id, n, steps_json, approved_by, approved_at, from_cases, run_id, base_n) SELECT ?, ?, COALESCE(MAX(n), 0) + 1, ?, ?, ?, ?, ?, ? FROM version WHERE procedure_id = ? HAVING COALESCE(MAX(n), 0) = ?',
  latest:
    'SELECT v.n, v.steps_json, v.approved_by, v.approved_at, v.from_cases, v.run_id, p.retired_at FROM version v JOIN work_procedure p ON p.id = v.procedure_id WHERE v.procedure_id = ? ORDER BY v.n DESC LIMIT 1',
  list: 'SELECT n, steps_json, approved_by, approved_at, from_cases, run_id FROM version WHERE procedure_id = ? ORDER BY n DESC LIMIT 100',
  maxN: 'SELECT MAX(n) AS n FROM version WHERE procedure_id = ?',
  procedure:
    'SELECT id, project_id, issue_type_id, owner_account_id, retired_at FROM work_procedure WHERE id = ? AND project_id = ?',
  byWorkType: 'SELECT id FROM work_procedure WHERE project_id = ? AND issue_type_id = ?',
  /** Each procedure's newest version (the reconciler's sweep list). */
  approved:
    'SELECT p.id, p.project_id, p.issue_type_id, p.retired_at, v.n, v.approved_at FROM work_procedure p JOIN version v ON v.procedure_id = p.id WHERE v.n = (SELECT MAX(n) FROM version WHERE procedure_id = p.id) ORDER BY p.id LIMIT 500',
  procedureById: 'SELECT id, project_id, issue_type_id, owner_account_id, retired_at FROM work_procedure WHERE id = ?',
  setOwner: 'UPDATE work_procedure SET owner_account_id = ? WHERE id = ?',
  retire: 'UPDATE work_procedure SET retired_at = ? WHERE id = ?',
  /**
   * Every procedure with its versions, newest first (M2-11 list-procedures, the project home); `?`
   * filters to one project. `listProcedures` keeps each procedure's first row: its newest version.
   * A plain key join, the shape `latest` (getCurrent) uses. Not a correlated subquery in the ON clause
   * (Forge SQL: ER_UNKNOWN_ERROR, 11.41.0), and not a derived MAX(n) table joined back to `version`:
   * on Forge SQL (11.52.0) that gave home no current version for a procedure whose v1 getCurrent
   * served at the same time (BL-01 7700893272). A cut-off at the LIMIT drops whole procedures from the
   * tail, never a newest version, because each procedure's rows start with its newest.
   */
  procedures:
    'SELECT p.id, p.project_id, p.issue_type_id, p.owner_account_id, p.retired_at, v.n, v.approved_at, v.run_id FROM work_procedure p LEFT JOIN version v ON v.procedure_id = p.id ORDER BY p.project_id, p.issue_type_id, p.id, v.n DESC LIMIT 1000',
  proceduresInProject:
    'SELECT p.id, p.project_id, p.issue_type_id, p.owner_account_id, p.retired_at, v.n, v.approved_at, v.run_id FROM work_procedure p LEFT JOIN version v ON v.procedure_id = p.id WHERE p.project_id = ? ORDER BY p.issue_type_id, p.id, v.n DESC LIMIT 1000',
  /** Work types in a project with a current version: one approved after any retirement (same rule as getCurrent). */
  currentTypes:
    'SELECT DISTINCT p.issue_type_id FROM work_procedure p JOIN version v ON v.procedure_id = p.id WHERE p.project_id = ? AND (p.retired_at IS NULL OR v.approved_at > p.retired_at)',
  /** After an approval: un-retire only if the retirement came before it (best effort; reads never rely on it). */
  unretire: 'UPDATE work_procedure SET retired_at = NULL WHERE id = ? AND retired_at IS NOT NULL AND retired_at < ?',
} as const;

export const STALE_DRAFT = 'STALE_DRAFT';

export interface ApproveInput {
  readonly procedureId: ProcedureId;
  readonly baseN: number;
  readonly steps: VersionSteps;
  readonly approvedBy: string;
  readonly approvedAt: number;
}

export type ApproveResult = { readonly ok: true; readonly n: number } | { readonly ok: false; readonly error: typeof STALE_DRAFT };

/** One statement. Zero rows (a newer version exists) or a duplicate key (a race) is `STALE_DRAFT`. */
export async function approveVersion(input: ApproveInput, client: ClientOptions = {}, newId: () => string = randomUUID): Promise<ApproveResult> {
  const { procedureId, baseN, steps, approvedBy, approvedAt } = input;
  try {
    const { affectedRows } = await execute(
      SQL.approve,
      [newId(), procedureId, JSON.stringify(steps), approvedBy, approvedAt, steps.N, steps.runId, baseN, procedureId, baseN],
      client,
    );
    return affectedRows === 1 ? { ok: true, n: baseN + 1 } : { ok: false, error: STALE_DRAFT };
  } catch (err: unknown) {
    if (err instanceof SqlError && err.code === 'ER_DUP_ENTRY') return { ok: false, error: STALE_DRAFT };
    throw err;
  }
}

export interface VersionRow {
  readonly n: number;
  readonly steps: VersionSteps;
  readonly approvedBy: string;
  readonly approvedAt: number;
  readonly fromCases: number;
  readonly runId: string | null;
}

interface VersionSql {
  n: unknown;
  steps_json: unknown;
  approved_by: string;
  approved_at: unknown;
  from_cases: unknown;
  run_id: string | null;
}

const toRow = (r: VersionSql): VersionRow => ({
  n: Number(r.n),
  steps: (typeof r.steps_json === 'string' ? JSON.parse(r.steps_json) : r.steps_json) as VersionSteps,
  approvedBy: r.approved_by,
  approvedAt: Number(r.approved_at),
  fromCases: Number(r.from_cases),
  runId: r.run_id,
});

/**
 * The version agents follow: the newest one, unless the procedure was retired after it was approved.
 * Re-approving clears a retirement by being newer than it, so no pointer is ever updated.
 */
export async function getCurrent(procedureId: ProcedureId, client: ClientOptions = {}): Promise<VersionRow | null> {
  const [r] = await query<VersionSql & { retired_at: unknown }>(SQL.latest, [procedureId], client);
  if (r === undefined) return null;
  const retiredAt = r.retired_at === null || r.retired_at === undefined ? null : Number(r.retired_at);
  return retiredAt !== null && retiredAt >= Number(r.approved_at) ? null : toRow(r);
}

/** Every version, newest first (at most 100). */
export async function listVersions(procedureId: ProcedureId, client: ClientOptions = {}): Promise<VersionRow[]> {
  return (await query<VersionSql>(SQL.list, [procedureId], client)).map(toRow);
}

/** max(n), or 0 before v1: the `baseN` a new draft approves against. */
export async function maxVersion(procedureId: ProcedureId, client: ClientOptions = {}): Promise<number> {
  const [r] = await query<{ n: unknown }>(SQL.maxN, [procedureId], client);
  return r === undefined || r.n === null ? 0 : Number(r.n);
}

export interface ProcedureRow {
  readonly id: ProcedureId;
  readonly projectId: string;
  readonly issueTypeId: string;
  readonly ownerAccountId: string | null;
  readonly retiredAt: number | null;
}

/** A procedure, found only inside `projectId` (the context project), retired or not. */
export async function findProcedure(id: ProcedureId, projectId: ProjectId, client: ClientOptions = {}): Promise<ProcedureRow | null> {
  const [r] = await query<{ id: string; project_id: unknown; issue_type_id: unknown; owner_account_id: string | null; retired_at: unknown }>(SQL.procedure, [id, projectId], client);
  if (r === undefined) return null;
  return { id: r.id as ProcedureId, projectId: String(r.project_id), issueTypeId: String(r.issue_type_id), ownerAccountId: r.owner_account_id, retiredAt: r.retired_at === null || r.retired_at === undefined ? null : Number(r.retired_at) };
}

/** A single-row update of the procedure's owner. */
export async function setOwner(id: ProcedureId, accountId: string, client: ClientOptions = {}): Promise<boolean> {
  return (await execute(SQL.setOwner, [accountId, id], client)).affectedRows === 1;
}

export async function retireProcedure(id: ProcedureId, at: number, client: ClientOptions = {}): Promise<boolean> {
  return (await execute(SQL.retire, [at, id], client)).affectedRows === 1;
}

/** Best-effort tidy-up after an approval, for readers that filter on `retired_at IS NULL`. */
export async function clearRetirement(id: ProcedureId, approvedAt: number, client: ClientOptions = {}): Promise<void> {
  await execute(SQL.unretire, [id, approvedAt], client);
}

/** The procedure of a work type (ADR-0024: project ID × issue type ID), or null. */
export async function procedureForWorkType(projectId: string, issueTypeId: string, client: ClientOptions = {}): Promise<ProcedureId | null> {
  const [r] = await query<{ id: string }>(SQL.byWorkType, [projectId, issueTypeId], client);
  return r === undefined ? null : (r.id as ProcedureId);
}

export interface ApprovedProcedure {
  readonly procedureId: ProcedureId;
  readonly projectId: string;
  readonly issueTypeId: string;
  readonly versionN: number;
  readonly approvedAt: number;
}

/** Every procedure with a current version (newest, not retired after it): what conformance watches. */
export async function approvedProcedures(client: ClientOptions = {}): Promise<ApprovedProcedure[]> {
  const rows = await query<{ id: string; project_id: unknown; issue_type_id: unknown; retired_at: unknown; n: unknown; approved_at: unknown }>(SQL.approved, [], client);
  return rows
    .filter((r) => r.retired_at === null || r.retired_at === undefined || Number(r.retired_at) < Number(r.approved_at))
    .map((r) => ({ procedureId: r.id as ProcedureId, projectId: String(r.project_id), issueTypeId: String(r.issue_type_id), versionN: Number(r.n), approvedAt: Number(r.approved_at) }));
}

/** The issue type IDs of `projectId` whose procedure has a current version (the display-condition set, M2-12). */
export async function typesWithCurrentVersion(projectId: ProjectId, client: ClientOptions = {}): Promise<string[]> {
  return (await query<{ issue_type_id: unknown }>(SQL.currentTypes, [projectId], client)).map((r) => String(r.issue_type_id));
}

/** A procedure by ID alone: only for queue consumers, which carry the ID and have no context project. */
export async function procedureById(id: ProcedureId, client: ClientOptions = {}): Promise<ProcedureRow | null> {
  const [r] = await query<{ id: string; project_id: unknown; issue_type_id: unknown; owner_account_id: string | null; retired_at: unknown }>(SQL.procedureById, [id], client);
  if (r === undefined) return null;
  return { id: r.id as ProcedureId, projectId: String(r.project_id), issueTypeId: String(r.issue_type_id), ownerAccountId: r.owner_account_id, retiredAt: r.retired_at === null || r.retired_at === undefined ? null : Number(r.retired_at) };
}

export interface ListedProcedureRow {
  readonly procedureId: ProcedureId;
  readonly projectId: ProjectId;
  readonly issueTypeId: string;
  readonly ownerAccountId: string | null;
  /** The current version (same rule as `getCurrent`), or null: none approved, or retired after it. */
  readonly currentN: number | null;
  /** The run the current version was approved from (its page is the approved view), or null. */
  readonly currentRunId: string | null;
}

/** Procedures listed at most (one row each). */
export const PROCEDURES_MAX = 200;

type ListedSql = { id: string; project_id: unknown; issue_type_id: unknown; owner_account_id: string | null; retired_at: unknown; n: unknown; approved_at: unknown; run_id?: string | null };

/** One procedure's newest row → its current version (same rule as `getCurrent`): none, or retired after it → null. */
function toListed(r: ListedSql): ListedProcedureRow {
  const retiredAt = r.retired_at === null || r.retired_at === undefined ? null : Number(r.retired_at);
  const hasVersion = r.n !== null && r.n !== undefined;
  const current = hasVersion && (retiredAt === null || retiredAt < Number(r.approved_at)) ? Number(r.n) : null;
  return { procedureId: r.id as ProcedureId, projectId: String(r.project_id) as ProjectId, issueTypeId: String(r.issue_type_id), ownerAccountId: r.owner_account_id, currentN: current, currentRunId: current === null ? null : (r.run_id ?? null) };
}

/** Procedures (at most 200), each with its current version: one statement, the caller filters by Browse. */
export async function listProcedures(projectId: ProjectId | null, client: ClientOptions = {}): Promise<ListedProcedureRow[]> {
  const rows = projectId === null ? await query<ListedSql>(SQL.procedures, [], client) : await query<ListedSql>(SQL.proceduresInProject, [projectId], client);
  // Rows come newest version first within each procedure, so a procedure's first row is its newest.
  const newest = new Map<string, ListedSql>();
  for (const r of rows) if (!newest.has(r.id)) newest.set(r.id, r);
  return [...newest.values()].slice(0, PROCEDURES_MAX).map(toListed);
}
