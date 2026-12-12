/**
 * The event log (docs/architecture.md §2, history module). A `Case` is one resolved issue and the
 * ordered activities it went through. The team comes from a field (`teamFieldId`), never from the
 * API actor, so change records carry no actor at all.
 */
import {
  STATUS_FIELD_ID,
  activityFromField,
  activityFromStatus,
  parseStatusId,
  type ActivityId,
  type FieldId,
  type IssueId,
  type IssueTypeId,
  type ProjectId,
} from '../ids';

/** One changed field in one Jira changelog history: the shape the Jira adapter (M1-03) produces. */
export interface ChangeRecord {
  /** Epoch ms of the history. */
  readonly at: number;
  readonly fieldId: FieldId;
  /** The new value's ID (status ID, option ID, team ID), or `null` when the field was cleared. */
  readonly toId: string | null;
  /** The changelog history ID. Several fields changed together share it. */
  readonly changeId: string;
}

export interface Event {
  readonly activityId: ActivityId;
  /** Epoch ms. */
  readonly at: number;
  /** The team field's value ID when the event happened, or `null` when unset or not configured. */
  readonly team: string | null;
  readonly source: 'status' | 'field';
  /** 0-based position in the case's deterministic order. */
  readonly seq: number;
}

export type AttributeValue = string | number | null;

export interface Case {
  readonly issueId: IssueId;
  readonly projectId: ProjectId;
  readonly issueTypeId: IssueTypeId;
  /** Epoch ms. */
  readonly resolvedAt: number;
  readonly attributes: Readonly<Record<FieldId, AttributeValue>>;
  readonly events: readonly Event[];
}

export interface BuildCaseInput {
  readonly issueId: IssueId;
  readonly projectId: ProjectId;
  readonly issueTypeId: IssueTypeId;
  readonly resolvedAt: number;
  readonly attributes: Readonly<Record<FieldId, AttributeValue>>;
  /** Only the fields that are activities, the team field, and synthetic creation-time records. */
  readonly changes: readonly ChangeRecord[];
  readonly teamFieldId: FieldId | null;
}

function compareIds(a: string, b: string): number {
  const digits = /^[0-9]+$/;
  if (digits.test(a) && digits.test(b) && a.length !== b.length) return a.length - b.length;
  return a < b ? -1 : a > b ? 1 : 0;
}

/** A total order: `at`, then `changeId`, then the team field first, then `fieldId`, then `toId`. */
function compareChanges(teamFieldId: FieldId | null) {
  return (a: ChangeRecord, b: ChangeRecord): number =>
    a.at - b.at ||
    compareIds(a.changeId, b.changeId) ||
    Number(b.fieldId === teamFieldId) - Number(a.fieldId === teamFieldId) ||
    compareIds(a.fieldId, b.fieldId) ||
    compareIds(a.toId ?? '', b.toId ?? '');
}

/** The activity a change records, or `null` when it records none (a cleared field, a bad ID). */
function activityOf(change: ChangeRecord): Pick<Event, 'activityId' | 'source'> | null {
  if (change.toId === null) return null;
  if (change.fieldId === STATUS_FIELD_ID) {
    const statusId = parseStatusId(change.toId);
    return statusId === null ? null : { activityId: activityFromStatus(statusId), source: 'status' };
  }
  const activityId = activityFromField(change.fieldId, change.toId);
  return activityId === null ? null : { activityId, source: 'field' };
}

/**
 * Builds a case whose events are in a deterministic order: the same changes in any order give an
 * identical case. Team field changes set the team for the events after them and are not events.
 * Records with a non-finite `at` or a value that is not an ID are dropped; this never throws.
 */
export function buildCase(input: BuildCaseInput): Case {
  const sorted = input.changes.filter((c) => Number.isFinite(c.at)).sort(compareChanges(input.teamFieldId));
  const events: Event[] = [];
  let team: string | null = null;
  for (const change of sorted) {
    if (change.fieldId === input.teamFieldId) {
      team = change.toId;
      continue;
    }
    const activity = activityOf(change);
    if (activity !== null) events.push({ ...activity, at: change.at, team, seq: events.length });
  }
  return {
    issueId: input.issueId,
    projectId: input.projectId,
    issueTypeId: input.issueTypeId,
    resolvedAt: input.resolvedAt,
    attributes: { ...input.attributes },
    events,
  };
}
