/**
 * Type tests, checked by `npm run typecheck` (tsc includes src/**). Each `@ts-expect-error` fails
 * the typecheck if the line below it ever compiles, so the brands cannot silently erode.
 */
import type { ActivityId, IssueId, ProjectId, StatusId } from './ids';
import { activityFromStatus, parseStatusId } from './ids';
import { stepKey, type StepKey } from './draft';

declare const statusId: StatusId;
declare const issueId: IssueId;
declare const activityId: ActivityId;

function takesIssueId(id: IssueId): IssueId {
  return id;
}

takesIssueId(issueId);
// @ts-expect-error -- a StatusId is not an IssueId (ADR-0024)
takesIssueId(statusId);
// @ts-expect-error -- a bare string is not an IssueId: it must go through parseIssueId
takesIssueId('10001');

// @ts-expect-error -- a status name (or any string) is not an ActivityId
export const fromName: ActivityId = 'In Progress';
// @ts-expect-error -- activityFromStatus takes a StatusId, not a name
activityFromStatus('Done');
// @ts-expect-error -- parsers return a nullable ID that must be checked before use
activityFromStatus(parseStatusId('10001'));

// @ts-expect-error -- a step key is derived from the activity, not written as a string
export const keyFromLabel: StepKey = 'Approve refund';
export const key: StepKey = stepKey(activityId);
// @ts-expect-error -- IDs of different kinds do not mix
export const project: ProjectId = issueId;
