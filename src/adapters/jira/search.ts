import type { FieldId, IssueTypeId, ProjectId } from '../../domain/ids';
import { attributeValue } from './fields';
import { asArray, asString, isRecord, JiraError, jiraJson, type JiraTransport } from './http';

/** One resolved issue, as the skeleton needs it: IDs and times only. */
export interface ResolvedIssue {
  readonly issueId: string;
  readonly statusId: string | null;
  readonly issueTypeId: string | null;
  readonly resolvedAt: number;
  readonly createdAt: number | null;
  /** Attribute field ID → option ID or number (only fields with a value). */
  readonly attributes: Readonly<Record<string, string | number>>;
}

/** The skeleton read at most 100 items (M1-03); the pipeline reads up to 500 (M2-03). */
export const SKELETON_MAX_ISSUES = 100;
export const PIPELINE_MAX_ISSUES = 500;
/** Jira caps `search/jql` pages at 100 (M0-03, `P1-search-site-cap.json`). */
export const SEARCH_PAGE_SIZE = 100;

export function resolvedJql(projectId: ProjectId, issueTypeId: IssueTypeId): string {
  return `project = ${projectId} AND issuetype = ${issueTypeId} AND resolution IS NOT EMPTY ORDER BY resolutiondate DESC`;
}

/** A resolved issue from a search or issue response; `null` when it is not resolved or not an issue. */
export function parseIssue(raw: unknown, attributeFields: readonly FieldId[]): ResolvedIssue | null {
  if (!isRecord(raw) || !isRecord(raw.fields)) return null;
  const id = asString(raw.id);
  const resolved = asString(raw.fields.resolutiondate);
  if (id === null || resolved === null || Number.isNaN(Date.parse(resolved))) return null;
  const created = asString(raw.fields.created);
  const fields = raw.fields;
  const attributes: Record<string, string | number> = {};
  for (const f of attributeFields) {
    const v = attributeValue(fields[f]);
    if (v !== null) attributes[f] = v;
  }
  return {
    issueId: id,
    statusId: isRecord(raw.fields.status) ? asString(raw.fields.status.id) : null,
    issueTypeId: isRecord(raw.fields.issuetype) ? asString(raw.fields.issuetype.id) : null,
    resolvedAt: Date.parse(resolved),
    createdAt: created === null || Number.isNaN(Date.parse(created)) ? null : Date.parse(created),
    attributes,
  };
}

/** `POST /rest/api/3/search/jql` for one work type's resolved issues, newest first, paged by `nextPageToken`. */
export async function searchResolved(
  transport: JiraTransport,
  projectId: ProjectId,
  issueTypeId: IssueTypeId,
  max = SKELETON_MAX_ISSUES,
  attributeFields: readonly FieldId[] = [],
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
      fields: ['resolutiondate', 'status', 'issuetype', 'created', ...attributeFields],
      maxResults: Math.min(SEARCH_PAGE_SIZE, max - out.length),
      ...(nextPageToken === undefined ? {} : { nextPageToken }),
    };
    const page = await jiraJson(transport, { method: 'POST', path: '/rest/api/3/search/jql', body });
    if (!isRecord(page)) throw new JiraError('bad_response', 200, '/rest/api/3/search/jql');
    for (const raw of asArray(page.issues)) {
      const issue = parseIssue(raw, attributeFields);
      if (issue !== null && out.length < max) out.push(issue);
    }
    nextPageToken = page.isLast === true ? undefined : (asString(page.nextPageToken) ?? undefined);
  } while (nextPageToken !== undefined && out.length < max && pages < maxPages);
  return out;
}
