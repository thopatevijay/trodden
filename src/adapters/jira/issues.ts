import { parseFieldId, parseIssueId, type FieldId, type IssueId } from '../../domain/ids';
import { asArray, asString, isRecord, JiraError, jiraJson, type JiraTransport } from './http';
import { parseIssue, type ResolvedIssue } from './search';
import { NAME_CAP } from './issueTypes';

/**
 * Issue lookups for the evidence popover (M2-07), through `POST /rest/api/3/issue/bulkfetch`. As the
 * user, an issue the viewer cannot browse is left out; a deleted ID is left out too (recorded: absent
 * from `issues`, `issueErrors: []`). Every summary and option value is untrusted text, capped here.
 */
export const BULKFETCH_MAX = 100;
export const SUMMARY_CAP = 255;

const capped = (s: string, max: number): string => (s.length > max ? `${s.slice(0, max - 1)}…` : s);

export interface IssueRef {
  readonly id: IssueId;
  readonly key: string;
  readonly summary: string;
}

async function bulkfetch(transport: JiraTransport, ids: readonly string[], fields: readonly string[]): Promise<unknown[]> {
  if (ids.length === 0) return [];
  if (ids.length > BULKFETCH_MAX) throw new RangeError(`bulkfetch takes at most ${BULKFETCH_MAX} IDs`);
  const path = '/rest/api/3/issue/bulkfetch';
  const body = await jiraJson(transport, { method: 'POST', path, body: { issueIdsOrKeys: ids, fields } });
  if (!isRecord(body)) throw new JiraError('bad_response', 200, path);
  return asArray(body.issues);
}

/** Key and summary of each issue the transport's principal can see; IDs it cannot see are absent. */
export async function issueRefs(transport: JiraTransport, ids: readonly IssueId[]): Promise<Map<IssueId, IssueRef>> {
  const out = new Map<IssueId, IssueRef>();
  for (const raw of await bulkfetch(transport, ids, ['summary'])) {
    if (!isRecord(raw)) continue;
    const id = parseIssueId(asString(raw.id));
    const key = asString(raw.key);
    if (id === null || key === null || !ids.includes(id)) continue;
    const summary = isRecord(raw.fields) ? asString(raw.fields.summary) : null;
    out.set(id, { id, key: capped(key, 32), summary: capped(summary ?? '', SUMMARY_CAP) });
  }
  return out;
}

/**
 * Option names for select fields, read from issues that carry them: `fieldId → (option ID → value)`.
 * Used to name a categorical rule's values without the admin-only field-options API.
 */
export async function optionNames(transport: JiraTransport, ids: readonly IssueId[], fieldIds: readonly FieldId[]): Promise<Map<FieldId, Map<string, string>>> {
  const out = new Map<FieldId, Map<string, string>>();
  if (fieldIds.length === 0) return out;
  for (const raw of await bulkfetch(transport, ids, fieldIds)) {
    if (!isRecord(raw) || !isRecord(raw.fields)) continue;
    for (const [k, v] of Object.entries(raw.fields)) {
      const fieldId = parseFieldId(k);
      if (fieldId === null || !isRecord(v)) continue;
      const optionId = asString(v.id);
      const value = asString(v.value);
      if (optionId === null || value === null) continue;
      const names = out.get(fieldId) ?? new Map<string, string>();
      names.set(optionId, capped(value, NAME_CAP));
      out.set(fieldId, names);
    }
  }
  return out;
}

/** The fields a conformance check reads first: where the issue lives and when it was resolved. */
export const CHECK_FIELDS = ['project', 'issuetype', 'status', 'resolutiondate', 'created'] as const;

export interface CheckIssue {
  readonly projectId: string;
  readonly issue: ResolvedIssue;
}

/**
 * One issue for a conformance check (M3-03), by `GET /rest/api/3/issue/{id}` (read-consistent, unlike
 * the search index) with minimal fields plus the given attribute fields. `null` when the issue is
 * gone or not resolved.
 */
export async function issueForCheck(transport: JiraTransport, issueId: IssueId, attributeFields: readonly FieldId[] = []): Promise<CheckIssue | null> {
  const fields = [...CHECK_FIELDS, ...attributeFields].join(',');
  let raw: unknown;
  try {
    raw = await jiraJson(transport, { method: 'GET', path: `/rest/api/3/issue/${issueId}?fields=${encodeURIComponent(fields)}` });
  } catch (err: unknown) {
    if (err instanceof JiraError && err.code === 'not_found') return null;
    throw err;
  }
  const issue = parseIssue(raw, attributeFields);
  const project = isRecord(raw) && isRecord(raw.fields) && isRecord(raw.fields.project) ? asString(raw.fields.project.id) : null;
  return issue === null || project === null ? null : { projectId: project, issue };
}
