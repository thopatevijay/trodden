/**
 * The ground truth as the event log discovery would read back from Jira (M2-04 AC 2). Each case
 * becomes the change records the seed consumer writes: a creation record (the received status, team
 * Support), then for every step a Team change *before* the status change (BL-01 7653265181), each in
 * its own changelog history. They go through the real `buildCase`, as the collect consumer's do.
 */
import { buildCase, type ChangeRecord, type Case } from '../history';
import { STATUS_FIELD_ID, type FieldId, type IssueId, type IssueTypeId, type ProjectId, type StatusId } from '../ids';
import type { GroundTruthCase, SampleActivity } from './refund-ground-truth';

export interface SampleIds {
  readonly projectId: ProjectId;
  readonly issueTypeId: IssueTypeId;
  readonly statusIds: Readonly<Record<SampleActivity, StatusId>>;
  readonly amountFieldId: FieldId;
  readonly accountTypeFieldId: FieldId;
  readonly teamFieldId: FieldId;
  /** Issue ID of seed index 0; index i gets `firstIssueId + i`. */
  readonly firstIssueId: number;
  /** Epoch ms of the first case's creation. */
  readonly t0: number;
}

const HOUR = 3_600_000;
const MINUTE = 60_000;

function changesFor(c: GroundTruthCase, ids: SampleIds, start: number): ChangeRecord[] {
  const changes: ChangeRecord[] = [];
  let history = 0;
  const push = (at: number, fieldId: FieldId, toId: string): void => {
    history++;
    changes.push({ at, fieldId, toId, changeId: `${c.index}-${history}` });
  };
  let team: string | null = null;
  c.steps.forEach((step, i) => {
    const at = start + i * HOUR;
    if (step.team !== team) push(at, ids.teamFieldId, step.team);
    team = step.team;
    push(at + MINUTE, STATUS_FIELD_ID, ids.statusIds[step.activity]);
  });
  return changes;
}

/** One `Case` per ground-truth case; attributes keyed by field ID (ADR-0024). */
export function groundTruthEventLog(truth: readonly GroundTruthCase[], ids: SampleIds): Case[] {
  return truth.map((c) => {
    const start = ids.t0 + c.index * 24 * HOUR;
    return buildCase({
      issueId: String(ids.firstIssueId + c.index) as IssueId,
      projectId: ids.projectId,
      issueTypeId: ids.issueTypeId,
      resolvedAt: start + c.steps.length * HOUR,
      attributes: { [ids.amountFieldId]: c.amount, [ids.accountTypeFieldId]: c.accountType },
      changes: changesFor(c, ids, start),
      teamFieldId: ids.teamFieldId,
    });
  });
}
