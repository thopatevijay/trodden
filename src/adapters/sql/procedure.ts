import type { ProcedureId, ProjectId } from '../../domain/ids';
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
