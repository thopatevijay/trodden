import { compareIds, parseIssueTypeId } from '../../domain/ids';
import { getProjectProperty, isRecord, setProjectProperty, type AdminTransport } from './admin';

/**
 * The issue panel's display condition (ADR-0010 amendment, M2-12): the project entity property
 * `trodden.procedures = { issueTypeIds }`, the work types with a current approved version. The
 * manifest's Jira expression checks the issue's type against it, so the panel appears only where a
 * procedure applies. Written as the app after an approval or a retirement: the value is read first
 * and the PUT is skipped when the set is unchanged, so a repeated write is a no-op.
 */
export const PROCEDURES_PROPERTY = 'trodden.procedures';

export interface ProceduresProperty {
  readonly issueTypeIds: readonly string[];
}

/** The stored form: valid issue type IDs only, unique and sorted, so equal sets compare equal. */
export function proceduresValue(issueTypeIds: readonly string[]): ProceduresProperty {
  const ids = [...new Set(issueTypeIds.filter((id) => parseIssueTypeId(id) !== null))].sort(compareIds);
  return { issueTypeIds: ids };
}

function sameSet(stored: unknown, next: ProceduresProperty): boolean {
  if (!isRecord(stored) || !Array.isArray(stored.issueTypeIds)) return false;
  const current = proceduresValue(stored.issueTypeIds.map(String)).issueTypeIds;
  return current.length === stored.issueTypeIds.length && current.join(',') === next.issueTypeIds.join(',');
}

export type WriteOutcome = 'written' | 'unchanged';

/** Sets the project's property to exactly `issueTypeIds`; `unchanged` (no PUT) when it already holds them. */
export async function writeProcedureTypes(t: AdminTransport, projectId: string, issueTypeIds: readonly string[]): Promise<WriteOutcome> {
  const next = proceduresValue(issueTypeIds);
  if (sameSet(await getProjectProperty(t, projectId, PROCEDURES_PROPERTY), next)) return 'unchanged';
  await setProjectProperty(t, projectId, PROCEDURES_PROPERTY, next);
  return 'written';
}
