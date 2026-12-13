import { isRecord, asArray, asString } from '../../adapters/jira/http';
import { parseIssueId, type IssueId } from '../../domain/ids';
import { pushChecks, type ConformanceEvent } from '../consumers/conformance-check';

/**
 * `avi:jira:updated:issue` trigger (ADR-0005, M3-03): when an update's changelog sets a resolution,
 * push `{ issueId }` to the `conformance` queue. Nothing else is read from the event, and no Jira or
 * SQL call is made here. Delivery is at least once; the check's UNIQUE key absorbs repeats.
 */

/** The issue ID when the event's changelog sets a resolution (non-empty `to`), else null. */
export function resolvedIssueId(event: unknown): IssueId | null {
  if (!isRecord(event) || !isRecord(event.issue) || !isRecord(event.changelog)) return null;
  const setsResolution = asArray(event.changelog.items).some((i) => isRecord(i) && (i.fieldId === 'resolution' || i.field === 'resolution') && (asString(i.to) ?? '') !== '');
  return setsResolution ? parseIssueId(event.issue.id) : null;
}

/** The queue messages for an event: `[{ issueId }]` or none. */
export function messagesFor(event: unknown): ConformanceEvent[] {
  const issueId = resolvedIssueId(event);
  return issueId === null ? [] : [{ issueId }];
}

export interface TriggerDeps {
  readonly push: (issueIds: readonly string[]) => Promise<void>;
}

export async function onIssueUpdated(event: unknown, deps: TriggerDeps = { push: (ids) => pushChecks(ids) }): Promise<number> {
  const messages = messagesFor(event);
  if (messages.length > 0) await deps.push(messages.map((m) => m.issueId));
  return messages.length;
}

/** Forge trigger: `trigger: [{ key, function: issue-resolved, events: [avi:jira:updated:issue] }]`. */
export async function handler(event: unknown): Promise<void> {
  await onIssueUpdated(event);
}
