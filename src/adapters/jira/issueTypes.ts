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

/** Status ID → name for a project, from `GET /rest/api/3/statuses/search?projectId=`, every page. */
export async function statusNames(transport: JiraTransport, projectId: ProjectId): Promise<Map<StatusId, string>> {
  const names = new Map<StatusId, string>();
  let startAt = 0;
  for (let guard = 0; guard < 20; guard++) {
    const path = `/rest/api/3/statuses/search?projectId=${encodeURIComponent(projectId)}&startAt=${startAt}&maxResults=200`;
    const page = await jiraJson(transport, { method: 'GET', path });
    if (!isRecord(page)) throw new JiraError('bad_response', 200, path);
    const values = asArray(page.values);
    for (const v of values) {
      if (!isRecord(v)) continue;
      const id = parseStatusId(asString(v.id));
      const name = asString(v.name);
      if (id !== null && name !== null) names.set(id, cap(name));
    }
    if (page.isLast === true || values.length === 0) break;
    startAt += values.length;
  }
  return names;
}
