import type { ChangeRecord } from '../../domain/history';
import { parseFieldId, parseIssueTypeId, parseProjectId, parseStatusId, STATUS_FIELD_ID, type FieldId, type IssueTypeId, type ProjectId, type StatusId } from '../../domain/ids';
import { changeRecords, statusItems } from './changelog';
import { attributeValue } from './fields';
import { asArray, asString, isRecord, JiraError, jiraJson, type JiraTransport } from './http';
import { NAME_CAP } from './issueTypes';

/**
 * The issue panel's single Jira read (M2-12): `GET /rest/api/3/issue/{id}` **as the user**, with the
 * status, work type, project, creation time and the version's rule fields, plus its changelog
 * (`expand=changelog,names,transitions`). Jira answers 404 to a user without Browse (M0-03 `P7-*`), so this read is
 * the BROWSE check (ADR-0011 amendment): 401/403/404 → `null`. Only IDs are read from the changelog;
 * the names read are the current status's, the rule fields' names (`names`) and their values' names
 * (a select option's `value`), resolved now as the viewer (ADR-0024), capped, and never stored.
 * The statuses' live names come from the same read: the current status and every transition's target
 * (`expand=transitions`; the sample workflow's transitions are global, so that is every status). A step
 * whose status is neither keeps the "Status <id>" fallback (BL-01, M2-GATE).
 */
export interface PanelIssue {
  readonly projectId: ProjectId;
  readonly issueTypeId: IssueTypeId;
  readonly status: { readonly id: StatusId; readonly name: string | null };
  /** Status ID → live name, as the viewer: the current status and the transitions' targets. */
  readonly statusNames: Readonly<Record<string, string>>;
  /** Status change records, oldest-status record included; the current status is always the last. */
  readonly changes: readonly ChangeRecord[];
  readonly attributes: Readonly<Record<string, string | number>>;
  /** Rule field ID → its display name and the value's display text, for the "because" line. */
  readonly display: Readonly<Record<string, { readonly field: string | null; readonly value: string | null }>>;
}

/** The panel's 2 s p95 budget leaves room for one slow read, not a 10 s one. */
export const PANEL_JIRA_TIMEOUT_MS = 5_000;

const capped = (s: string | null): string | null => (s === null ? null : s.length > NAME_CAP ? `${s.slice(0, NAME_CAP - 1)}…` : s);

export function panelIssuePath(issueId: string, attributeFields: readonly FieldId[]): string {
  const fields = ['status', 'issuetype', 'project', 'created', ...attributeFields.filter((f) => parseFieldId(f) !== null)];
  return `/rest/api/3/issue/${encodeURIComponent(issueId)}?fields=${fields.map(encodeURIComponent).join(',')}&expand=changelog,names,transitions`;
}

/** The changes, ending with the current status: an embedded changelog holds at most 100 histories. */
function withCurrent(changes: ChangeRecord[], statusId: StatusId): ChangeRecord[] {
  const sorted = [...changes].sort((a, b) => a.at - b.at || (a.changeId < b.changeId ? -1 : 1));
  const last = sorted.at(-1);
  if (last?.toId === statusId) return sorted;
  return [...sorted, { at: (last?.at ?? 0) + 1, fieldId: STATUS_FIELD_ID, toId: statusId, changeId: 'current' }];
}

function attributesOf(f: Record<string, unknown>, names: Record<string, unknown>, attributeFields: readonly FieldId[]) {
  const attributes: Record<string, string | number> = {};
  const display: Record<string, { field: string | null; value: string | null }> = {};
  for (const id of attributeFields) {
    const raw = f[id];
    const v = attributeValue(raw);
    if (v !== null) attributes[id] = v;
    const value = typeof raw === 'number' ? String(raw) : isRecord(raw) ? asString(raw.value) : null;
    display[id] = { field: capped(asString(names[id])), value: capped(value) };
  }
  return { attributes, display };
}

/** The current status's name plus each transition target's (`to: { id, name }`), capped. */
function statusNamesOf(raw: unknown, statusId: StatusId, current: string | null): Record<string, string> {
  const out: Record<string, string> = {};
  for (const tr of asArray(isRecord(raw) ? raw.transitions : undefined)) {
    const to = isRecord(tr) && isRecord(tr.to) ? tr.to : null;
    const id = parseStatusId(asString(to?.id));
    const name = capped(asString(to?.name));
    if (id !== null && name !== null) out[id] = name;
  }
  if (current !== null) out[statusId] = current;
  return out;
}

function parse(raw: unknown, attributeFields: readonly FieldId[], path: string): PanelIssue {
  const f = isRecord(raw) && isRecord(raw.fields) ? raw.fields : null;
  const status = f !== null && isRecord(f.status) ? f.status : null;
  const statusId = parseStatusId(asString(status?.id));
  const projectId = parseProjectId(f !== null && isRecord(f.project) ? asString(f.project.id) : null);
  const issueTypeId = parseIssueTypeId(f !== null && isRecord(f.issuetype) ? asString(f.issuetype.id) : null);
  if (f === null || statusId === null || projectId === null || issueTypeId === null) throw new JiraError('bad_response', 200, path);
  const changelog = isRecord(raw) && isRecord(raw.changelog) ? raw.changelog : {};
  const histories = asArray(changelog.histories).flatMap(statusItems);
  const created = Date.parse(asString(f.created) ?? '');
  const createdAt = Number.isNaN(created) ? null : created;
  const records = changeRecords({ issueId: '', statusId, issueTypeId, resolvedAt: createdAt ?? 0, createdAt, attributes: {} }, histories);
  const { attributes, display } = attributesOf(f, isRecord(raw) && isRecord(raw.names) ? raw.names : {}, attributeFields);
  const name = capped(asString(status?.name));
  return { projectId, issueTypeId, status: { id: statusId, name }, statusNames: statusNamesOf(raw, statusId, name), changes: withCurrent(records, statusId), attributes, display };
}

/** The issue as the user, or `null` when Jira says it doesn't exist or the user can't see it. */
export async function readPanelIssue(transport: JiraTransport, issueId: string, attributeFields: readonly FieldId[]): Promise<PanelIssue | null> {
  const path = panelIssuePath(issueId, attributeFields);
  try {
    return parse(await jiraJson(transport, { method: 'GET', path }, PANEL_JIRA_TIMEOUT_MS), attributeFields, path);
  } catch (err: unknown) {
    if (err instanceof JiraError && (err.code === 'not_found' || err.code === 'forbidden')) return null;
    throw err;
  }
}
