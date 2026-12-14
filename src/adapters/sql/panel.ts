import type { IssueId, IssueTypeId, ProcedureId, ProjectId } from '../../domain/ids';
import type { VersionSteps } from '../../domain/procedure/version';
import { query, type ClientOptions } from './client';

/**
 * The issue panel's two statements (M2-12; budget: at most 2 SQL statements per load).
 * 1. The work type's procedure and its newest version, in one statement (LEFT JOIN on a derived
 *    MAX(n) table, never a correlated subquery in the ON clause: Forge SQL rejects that with
 *    ER_UNKNOWN_ERROR, BL-01 7691606098), with
 *    the version's open drift alerts counted by a subquery (M3-04: "Drift open on vN").
 * 2. The latest `agent_read` audit row for the issue. The row contract M2-09/M2-11 write:
 *    `kind = 'agent_read'`, `version_n`, `actor_account_id`, `created_at`, and
 *    `data_json = { surface: 'action' | 'mcp' | 'skill_md', issueId?: string }`.
 */
export const PANEL_SQL = {
  procedure:
    'SELECT p.id, p.retired_at, v.n, v.steps_json, v.approved_at, (SELECT COUNT(*) FROM drift_alert a WHERE a.procedure_id = p.id AND a.version_n = v.n AND NOT EXISTS (SELECT 1 FROM drift_alert_resolution r WHERE r.alert_id = a.id)) AS drift_open FROM work_procedure p LEFT JOIN (SELECT procedure_id, MAX(n) AS max_n FROM version GROUP BY procedure_id) m ON m.procedure_id = p.id LEFT JOIN version v ON v.procedure_id = m.procedure_id AND v.n = m.max_n WHERE p.project_id = ? AND p.issue_type_id = ?',
  latestRead:
    "SELECT procedure_id, version_n, actor_account_id, created_at, data_json FROM audit WHERE kind = 'agent_read' AND data_json->>'$.issueId' = ? ORDER BY created_at DESC LIMIT 1",
} as const;

export interface PanelProcedure {
  readonly id: ProcedureId;
  /** The version agents follow, or null: none approved yet, or retired after the newest approval. */
  readonly current: { readonly n: number; readonly steps: VersionSteps } | null;
  /** True when a version exists but the procedure was retired after it (same rule as `getCurrent`). */
  readonly retired: boolean;
  /** Open drift alerts on the current version (M3-04); 0 when there is no current version. */
  readonly driftOpen: number;
}

interface ProcedureSql {
  id: string;
  retired_at: unknown;
  n: unknown;
  steps_json: unknown;
  approved_at: unknown;
  drift_open: unknown;
}

const num = (v: unknown): number | null => (v === null || v === undefined ? null : Number(v));

/** Statement 1: the procedure for project × work type and its current version; null when there is none. */
export async function panelProcedure(projectId: ProjectId, issueTypeId: IssueTypeId, client: ClientOptions = {}): Promise<PanelProcedure | null> {
  const [r] = await query<ProcedureSql>(PANEL_SQL.procedure, [projectId, issueTypeId], client);
  if (r === undefined) return null;
  const n = num(r.n);
  const retiredAt = num(r.retired_at);
  const approvedAt = num(r.approved_at);
  if (n === null || approvedAt === null) return { id: r.id as ProcedureId, current: null, retired: false, driftOpen: 0 };
  if (retiredAt !== null && retiredAt >= approvedAt) return { id: r.id as ProcedureId, current: null, retired: true, driftOpen: 0 };
  const steps = (typeof r.steps_json === 'string' ? JSON.parse(r.steps_json) : r.steps_json) as VersionSteps;
  return { id: r.id as ProcedureId, current: { n, steps }, retired: false, driftOpen: num(r.drift_open) ?? 0 };
}

export const READ_SURFACES = ['action', 'mcp', 'skill_md'] as const;
export type ReadSurface = (typeof READ_SURFACES)[number];

export interface AgentReadRow {
  readonly procedureId: string | null;
  readonly versionN: number;
  readonly accountId: string;
  readonly at: number;
  readonly surface: ReadSurface;
}

interface ReadSql {
  procedure_id: string | null;
  version_n: unknown;
  actor_account_id: string;
  created_at: unknown;
  data_json: unknown;
}

/** Statement 2: the issue's latest audited agent read; null when none, or when the row is malformed. */
export async function latestAgentRead(issueId: IssueId, client: ClientOptions = {}): Promise<AgentReadRow | null> {
  const [r] = await query<ReadSql>(PANEL_SQL.latestRead, [issueId], client);
  if (r === undefined) return null;
  const data: unknown = typeof r.data_json === 'string' ? JSON.parse(r.data_json) : r.data_json;
  const surface = typeof data === 'object' && data !== null && 'surface' in data ? data.surface : null;
  const versionN = num(r.version_n);
  if (!READ_SURFACES.includes(surface as ReadSurface) || versionN === null) return null;
  return { procedureId: r.procedure_id, versionN, accountId: r.actor_account_id, at: Number(r.created_at), surface: surface as ReadSurface };
}
