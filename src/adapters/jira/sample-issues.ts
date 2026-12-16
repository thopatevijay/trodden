import type { ObjectKind } from '../../domain/sample/schema';
import { commentText } from '../../domain/suggestions/text';
import { AdminError, asArray, idOf, isRecord, send, type AdminTransport } from './admin';

/**
 * Sample work items and sample teardown (ADR-0021, M2-04), as the app from the seed consumer
 * (M0-02 measured asApp on every step). Each issue is created with its label and its
 * `trodden.seed` entity property in the same call, so an issue never exists untagged.
 */

const q = encodeURIComponent;

export interface NewSampleIssue {
  readonly projectId: string;
  readonly issueTypeId: string;
  readonly summary: string;
  readonly label: string;
  readonly fields: Readonly<Record<string, unknown>>;
  readonly property: { readonly key: string; readonly value: unknown };
}

const adf = (text: string): unknown => ({ type: 'doc', version: 1, content: [{ type: 'paragraph', content: [{ type: 'text', text }] }] });

export const SAMPLE_ISSUE_DESCRIPTION = 'Fictional sample case created by Trodden. Teams, not people. Remove it from the Trodden admin page.';

export async function createSampleIssue(t: AdminTransport, i: NewSampleIssue): Promise<string> {
  const res = await send(t, {
    method: 'POST',
    path: '/rest/api/3/issue',
    body: {
      fields: { project: { id: i.projectId }, issuetype: { id: i.issueTypeId }, summary: i.summary, labels: [i.label], description: adf(SAMPLE_ISSUE_DESCRIPTION), ...i.fields },
      properties: [{ key: i.property.key, value: i.property.value }],
    },
  });
  const id = isRecord(res.body) ? idOf(res.body.id) : null;
  if (id === null) throw new AdminError('bad_response', res.status, '/rest/api/3/issue');
  return id;
}

/** Sets one select option (the Team before each transition, BL-01 7653265181). */
export async function setOption(t: AdminTransport, issueId: string, fieldId: string, optionId: string): Promise<void> {
  await send(t, { method: 'PUT', path: `/rest/api/3/issue/${q(issueId)}`, body: { fields: { [fieldId]: { id: optionId } } } });
}

export async function transitionIssue(t: AdminTransport, issueId: string, transitionId: string): Promise<void> {
  await send(t, { method: 'POST', path: `/rest/api/3/issue/${q(issueId)}/transitions`, body: { transition: { id: transitionId } } });
}

/** Comments read back per sample case when resuming (the plan posts at most 2). */
export const SAMPLE_COMMENTS_READ = 50;

/** Plain text of an issue's comments, oldest first (to post only the missing ones on a resume). */
export async function sampleCommentTexts(t: AdminTransport, issueId: string): Promise<string[]> {
  const res = await send(t, { method: 'GET', path: `/rest/api/3/issue/${q(issueId)}/comment?startAt=0&maxResults=${SAMPLE_COMMENTS_READ}&orderBy=created` });
  return asArray(isRecord(res.body) ? res.body.comments : null)
    .filter(isRecord)
    .map((c) => commentText(c.body));
}

/** Posts one fictional sample comment (M3-08), as the app. */
export async function addSampleComment(t: AdminTransport, issueId: string, text: string): Promise<void> {
  await send(t, { method: 'POST', path: `/rest/api/3/issue/${q(issueId)}/comment`, body: { body: adf(text) } });
}

/** The issue's status ID, or `null` when the issue is gone. */
export async function issueStatus(t: AdminTransport, issueId: string): Promise<string | null> {
  const res = await send(t, { method: 'GET', path: `/rest/api/3/issue/${q(issueId)}?fields=status` }, [404]);
  if (res.status === 404 || !isRecord(res.body) || !isRecord(res.body.fields) || !isRecord(res.body.fields.status)) return null;
  return idOf(res.body.fields.status.id);
}

export interface FoundSampleIssue {
  readonly issueId: string;
  readonly statusId: string | null;
  readonly resolved: boolean;
  /** `trodden.seed.index`, or `null` when the property is missing or not ours. */
  readonly index: number | null;
}

function parseSeed(properties: unknown, key: string, projectId: string): number | null {
  const v = isRecord(properties) ? properties[key] : undefined;
  if (!isRecord(v) || v.sampleProjectId !== projectId || typeof v.index !== 'number' || !Number.isInteger(v.index) || v.index < 0) return null;
  return v.index;
}

/** Every issue of the project carrying the label, with its seed property (enhanced JQL search, paged). */
export async function searchSampleIssues(t: AdminTransport, projectId: string, label: string, propertyKey: string): Promise<FoundSampleIssue[]> {
  const out: FoundSampleIssue[] = [];
  let nextPageToken: string | undefined;
  for (let page = 0; page < 20; page++) {
    const res = await send(t, {
      method: 'POST',
      path: '/rest/api/3/search/jql',
      body: { jql: `project = ${projectId} AND labels = "${label}" ORDER BY created ASC`, fields: ['status', 'resolution'], properties: [propertyKey], maxResults: 100, ...(nextPageToken === undefined ? {} : { nextPageToken }) },
    });
    const body = isRecord(res.body) ? res.body : {};
    for (const issue of asArray(body.issues).filter(isRecord)) {
      const id = idOf(issue.id);
      if (id === null) continue;
      const fields = isRecord(issue.fields) ? issue.fields : {};
      const statusId = isRecord(fields.status) ? idOf(fields.status.id) : null;
      out.push({ issueId: id, statusId, resolved: isRecord(fields.resolution), index: parseSeed(issue.properties, propertyKey, projectId) });
    }
    nextPageToken = typeof body.nextPageToken === 'string' ? body.nextPageToken : undefined;
    if (nextPageToken === undefined) break;
  }
  return out;
}

/** True when the project holds any item without the sample label (Remove refuses to delete those). */
export async function hasUntaggedIssues(t: AdminTransport, projectId: string, label: string): Promise<boolean> {
  const res = await send(t, {
    method: 'POST',
    path: '/rest/api/3/search/jql',
    body: { jql: `project = ${projectId} AND (labels IS EMPTY OR labels != "${label}")`, fields: ['id'], maxResults: 1 },
  }, [400, 404]);
  // A JQL on a project ID that no longer exists is a 400: the project is already gone.
  if (res.status === 400 || res.status === 404) return false;
  return asArray(isRecord(res.body) ? res.body.issues : null).length > 0;
}

// ---- teardown ---------------------------------------------------------------------------------------

const DELETE_PATH: Readonly<Record<ObjectKind, (id: string) => string>> = {
  project: (id) => `/rest/api/3/project/${q(id)}?enableUndo=false`,
  workflowscheme: (id) => `/rest/api/3/workflowscheme/${q(id)}`,
  workflow: (id) => `/rest/api/3/workflow/${q(id)}`,
  status: (id) => `/rest/api/3/statuses?id=${q(id)}`,
  issuetypescreenscheme: (id) => `/rest/api/3/issuetypescreenscheme/${q(id)}`,
  screenscheme: (id) => `/rest/api/3/screenscheme/${q(id)}`,
  screen: (id) => `/rest/api/3/screens/${q(id)}`,
  issuetypescheme: (id) => `/rest/api/3/issuetypescheme/${q(id)}`,
  issuetype: (id) => `/rest/api/3/issuetype/${q(id)}`,
  field: (id) => `/rest/api/3/field/${q(id)}`,
};

export type DeleteOutcome = 'deleted' | 'gone' | 'kept';

/**
 * Deletes one recorded object. Idempotent: 404 is "gone". A 400 or 409 (still in use elsewhere,
 * e.g. a status another workflow took up) is "kept": left in place rather than forced. A field
 * delete answers 200 with an async task (M0-02); it is counted as deleted.
 */
export async function deleteObject(t: AdminTransport, kind: ObjectKind, id: string): Promise<DeleteOutcome> {
  const res = await send(t, { method: 'DELETE', path: DELETE_PATH[kind](id) }, [400, 404, 409]);
  if (res.status === 404) return 'gone';
  return res.status === 400 || res.status === 409 ? 'kept' : 'deleted';
}

export interface StoredStatus {
  readonly id: string;
  readonly name: string;
  readonly description: string;
}

/**
 * One global status as Jira stores it (`GET /statuses?id=`, OpenAPI JiraStatus[]), or `null` when it
 * is gone. Removal reads it before deleting, so a status the sample didn't create is never deleted.
 */
export async function readStatus(t: AdminTransport, id: string): Promise<StoredStatus | null> {
  const res = await send(t, { method: 'GET', path: `/rest/api/3/statuses?id=${q(id)}` }, [404]);
  if (res.status === 404) return null;
  const hit = asArray(res.body).filter(isRecord).find((s) => idOf(s.id) === id);
  if (hit === undefined) return null;
  return { id, name: typeof hit.name === 'string' ? hit.name : '', description: typeof hit.description === 'string' ? hit.description : '' };
}
