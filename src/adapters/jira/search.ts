import type { IssueTypeId, ProjectId } from '../../domain/ids';
import { asArray, asString, isRecord, JiraError, jiraJson, type JiraTransport } from './http';

/** One resolved issue, as the skeleton needs it: IDs and times only. */
export interface ResolvedIssue {
  readonly issueId: string;
  readonly statusId: string | null;
  readonly issueTypeId: string | null;
  readonly resolvedAt: number;
  readonly createdAt: number | null;
}

/** The skeleton reads at most this many items (M2-03 raises it to 500 with checkpoints). */
export const SKELETON_MAX_ISSUES = 100;
/** Jira caps `search/jql` pages at 100 (M0-03, `P1-search-site-cap.json`). */
export const SEARCH_PAGE_SIZE = 100;

export function resolvedJql(projectId: ProjectId, issueTypeId: IssueTypeId): string {
  return `project = ${projectId} AND issuetype = ${issueTypeId} AND resolution IS NOT EMPTY ORDER BY resolutiondate DESC`;
}

function parseIssue(raw: unknown): ResolvedIssue | null {
  if (!isRecord(raw) || !isRecord(raw.fields)) return null;
  const id = asString(raw.id);
  const resolved = asString(raw.fields.resolutiondate);
  if (id === null || resolved === null || Number.isNaN(Date.parse(resolved))) return null;
  const created = asString(raw.fields.created);
  return {
    issueId: id,
    statusId: isRecord(raw.fields.status) ? asString(raw.fields.status.id) : null,
    issueTypeId: isRecord(raw.fields.issuetype) ? asString(raw.fields.issuetype.id) : null,
    resolvedAt: Date.parse(resolved),
    createdAt: created === null || Number.isNaN(Date.parse(created)) ? null : Date.parse(created),
  };
}

/** `POST /rest/api/3/search/jql` for one work type's resolved issues, newest first, paged by `nextPageToken`. */
export async function searchResolved(
  transport: JiraTransport,
  projectId: ProjectId,
  issueTypeId: IssueTypeId,
  max = SKELETON_MAX_ISSUES,
): Promise<ResolvedIssue[]> {
  const out: ResolvedIssue[] = [];
  let nextPageToken: string | undefined;
  // Bounded even if Jira keeps returning a token with no usable issues.
  const maxPages = Math.ceil(max / SEARCH_PAGE_SIZE) + 1;
  let pages = 0;
  do {
    pages++;
    const body = {
      jql: resolvedJql(projectId, issueTypeId),
      fields: ['resolutiondate', 'status', 'issuetype', 'created'],
      maxResults: Math.min(SEARCH_PAGE_SIZE, max - out.length),
      ...(nextPageToken === undefined ? {} : { nextPageToken }),
    };
    const page = await jiraJson(transport, { method: 'POST', path: '/rest/api/3/search/jql', body });
    if (!isRecord(page)) throw new JiraError('bad_response', 200, '/rest/api/3/search/jql');
    for (const raw of asArray(page.issues)) {
      const issue = parseIssue(raw);
      if (issue !== null && out.length < max) out.push(issue);
    }
    nextPageToken = page.isLast === true ? undefined : (asString(page.nextPageToken) ?? undefined);
  } while (nextPageToken !== undefined && out.length < max && pages < maxPages);
  return out;
}
