import { parseIssueTypeId, parseStatusId, type IssueTypeId, type ProjectId, type StatusId } from '../../domain/ids';
import { asArray, asString, isRecord, JiraError, jiraJson, type JiraTransport } from './http';

/**
 * Names are resolved when read and never stored (ADR-0024). They are untrusted text (ADR-0012):
 * callers render them as text, capped.
 */
export const NAME_CAP = 120;
const cap = (s: string): string => (s.length > NAME_CAP ? `${s.slice(0, NAME_CAP - 1)}…` : s);

export interface WorkType {
  readonly id: IssueTypeId;
  readonly name: string;
}

/**
 * The project's issue types (sub-tasks excluded), from `GET /rest/api/3/project/{id}`. Called only
 * after the BROWSE guard: the project GET is not a visibility check (BL-01 7653764699).
 */
export async function projectWorkTypes(transport: JiraTransport, projectId: ProjectId): Promise<WorkType[]> {
  const path = `/rest/api/3/project/${projectId}`;
  const project = await jiraJson(transport, { method: 'GET', path });
  if (!isRecord(project)) throw new JiraError('bad_response', 200, path);
  return asArray(project.issueTypes)
    .filter((t): t is Record<string, unknown> => isRecord(t) && t.subtask !== true)
    .flatMap((t) => {
      const id = parseIssueTypeId(asString(t.id));
      const name = asString(t.name);
      return id === null || name === null ? [] : [{ id, name: cap(name) }];
    })
    .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
}

/**
 * Status ID → name for a project, as the viewer, from `GET /rest/api/3/project/{id}/statuses` (every
 * issue type's workflow statuses). Needs only `read:jira-work` and Browse, which the guard checked.
 */
export async function statusNames(transport: JiraTransport, projectId: ProjectId): Promise<Map<StatusId, string>> {
  const path = `/rest/api/3/project/${projectId}/statuses`;
  const types = await jiraJson(transport, { method: 'GET', path });
  if (!Array.isArray(types)) throw new JiraError('bad_response', 200, path);
  const names = new Map<StatusId, string>();
  for (const t of types) {
    if (!isRecord(t)) continue;
    for (const s of asArray(t.statuses)) {
      if (!isRecord(s)) continue;
      const id = parseStatusId(asString(s.id));
      const name = asString(s.name);
      if (id !== null && name !== null && !names.has(id)) names.set(id, cap(name));
    }
  }
  return names;
}

/**
 * Status ID → name for one work type's workflow (SOP mapping, M3-01), from the same
 * `GET /rest/api/3/project/{id}/statuses`; empty when the work type isn't in the project.
 */
export async function workTypeStatuses(transport: JiraTransport, projectId: ProjectId, issueTypeId: string): Promise<Map<StatusId, string>> {
  const path = `/rest/api/3/project/${projectId}/statuses`;
  const types = await jiraJson(transport, { method: 'GET', path });
  if (!Array.isArray(types)) throw new JiraError('bad_response', 200, path);
  const names = new Map<StatusId, string>();
  for (const t of types) {
    if (!isRecord(t) || asString(t.id) !== issueTypeId) continue;
    for (const s of asArray(t.statuses)) {
      if (!isRecord(s)) continue;
      const id = parseStatusId(asString(s.id));
      const name = asString(s.name);
      if (id !== null && name !== null) names.set(id, cap(name));
    }
  }
  return names;
}
