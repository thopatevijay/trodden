/**
 * Stable IDs (ADR-0024): everything is keyed by Jira or app IDs, never by names. Names are
 * resolved when read. Each ID is a branded string, so one kind cannot be passed where another is
 * expected. Parsers return `null` on a bad shape and never throw, because their input is user data.
 */

declare const brand: unique symbol;
/** A string that has passed the shape check for kind `B`. */
export type Brand<B extends string> = string & { readonly [brand]: B };

export type ProjectId = Brand<'ProjectId'>;
export type IssueTypeId = Brand<'IssueTypeId'>;
export type IssueId = Brand<'IssueId'>;
export type StatusId = Brand<'StatusId'>;
export type FieldId = Brand<'FieldId'>;
export type AccountId = Brand<'AccountId'>;
export type RunId = Brand<'RunId'>;
export type ProcedureId = Brand<'ProcedureId'>;
/** `status:<statusId>` or `field:<fieldId>:<valueId>`. Built only by the constructors below. */
export type ActivityId = Brand<'ActivityId'>;

/** Jira entity IDs (project, issue type, issue, status, option) are digit strings. */
const JIRA_ID = /^[0-9]{1,18}$/;
/** `customfield_<digits>`, or a system field ID such as `status`, `priority` or `issuetype`. */
const FIELD_ID = /^(customfield_[0-9]{1,18}|[a-z][a-zA-Z]{0,63})$/;
/** Atlassian account IDs: `5b10a2844c20165700ede21g`, `557058:f58131cb-…`, `qm:…`. */
const ACCOUNT_ID = /^[A-Za-z0-9:_-]{1,128}$/;
/** App-generated row IDs (UUIDs or digits). */
const APP_ID = /^[A-Za-z0-9_-]{1,64}$/;
/** A field value used as an activity: a Jira ID (an option ID) or a UUID (a team ID). Never a name. */
const VALUE_ID = /^([0-9]{1,18}|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/;

function parser<T extends string>(shape: RegExp): (raw: unknown) => T | null {
  return (raw) => (typeof raw === 'string' && shape.test(raw) ? (raw as T) : null);
}

export const parseProjectId = parser<ProjectId>(JIRA_ID);
export const parseIssueTypeId = parser<IssueTypeId>(JIRA_ID);
export const parseIssueId = parser<IssueId>(JIRA_ID);
export const parseStatusId = parser<StatusId>(JIRA_ID);
export const parseFieldId = parser<FieldId>(FIELD_ID);
export const parseAccountId = parser<AccountId>(ACCOUNT_ID);
export const parseRunId = parser<RunId>(APP_ID);
export const parseProcedureId = parser<ProcedureId>(APP_ID);
export const parseValueId = parser<string>(VALUE_ID);

/** The ID of the status field in change records. */
export const STATUS_FIELD_ID = 'status' as FieldId;

/** The activity of entering a status. */
export function activityFromStatus(statusId: StatusId): ActivityId {
  return `status:${statusId}` as ActivityId;
}

/** The activity of a field taking a value. `null` when `valueId` is not an ID. */
export function activityFromField(fieldId: FieldId, valueId: string): ActivityId | null {
  if (parseValueId(valueId) === null) return null;
  return `field:${fieldId}:${valueId}` as ActivityId;
}

/** Accepts only the two shapes above with valid IDs; a status name, for example, is `null`. */
export function parseActivityId(raw: unknown): ActivityId | null {
  if (typeof raw !== 'string') return null;
  const parts = raw.split(':');
  if (parts.length === 2 && parts[0] === 'status') {
    const statusId = parseStatusId(parts[1]);
    return statusId === null ? null : activityFromStatus(statusId);
  }
  if (parts.length === 3 && parts[0] === 'field') {
    const fieldId = parseFieldId(parts[1]);
    return fieldId === null || parts[2] === undefined ? null : activityFromField(fieldId, parts[2]);
  }
  return null;
}

/** Orders IDs: digit strings numerically (`9` before `10`), everything else as plain text. */
export function compareIds(a: string, b: string): number {
  const digits = /^[0-9]+$/;
  if (digits.test(a) && digits.test(b) && a.length !== b.length) return a.length - b.length;
  return a < b ? -1 : a > b ? 1 : 0;
}
