import type { IssueTypeId, ProcedureId, ProjectId } from '../../domain/ids';
import { query, type ClientOptions } from './client';

/** A procedure as the privacy settings need it: its ID and owner, found only inside one project. */
export interface ProcedureOwner {
  readonly id: ProcedureId;
  readonly ownerAccountId: string | null;
}

export const SELECT_PROCEDURE_IN_PROJECT = 'SELECT id, owner_account_id FROM work_procedure WHERE id = ? AND project_id = ? AND retired_at IS NULL';

/** The procedure when it exists in `projectId` (the context project); otherwise `null`. */
export async function findProcedureInProject(id: ProcedureId, projectId: ProjectId, client: ClientOptions = {}): Promise<ProcedureOwner | null> {
  const [row] = await query<{ id: string; owner_account_id: string | null }>(SELECT_PROCEDURE_IN_PROJECT, [id, projectId], client);
  return row === undefined ? null : { id: row.id as ProcedureId, ownerAccountId: row.owner_account_id };
}

export const SELECT_PROCEDURE_BY_TYPE = 'SELECT id FROM work_procedure WHERE project_id = ? AND issue_type_id = ?';

/**
 * The procedure ID for a project and work type (a UNIQUE pair), or `null`. Retirement is not judged
 * here: `getCurrent` (versions.ts) decides it against the newest approval.
 */
export async function findProcedureByType(projectId: ProjectId, issueTypeId: IssueTypeId, client: ClientOptions = {}): Promise<ProcedureId | null> {
  const [row] = await query<{ id: string }>(SELECT_PROCEDURE_BY_TYPE, [projectId, issueTypeId], client);
  return row === undefined ? null : (row.id as ProcedureId);
}

export const SELECT_OWNED_IN_PROJECT = 'SELECT id FROM work_procedure WHERE project_id = ? AND owner_account_id = ? AND retired_at IS NULL LIMIT 1';

/** True when the account owns a non-retired procedure in the project (who may change the team field, ADR-0033). */
export async function ownsProcedureInProject(projectId: ProjectId, accountId: string, client: ClientOptions = {}): Promise<boolean> {
  const rows = await query<{ id: string }>(SELECT_OWNED_IN_PROJECT, [projectId, accountId], client);
  return rows.length > 0;
}
