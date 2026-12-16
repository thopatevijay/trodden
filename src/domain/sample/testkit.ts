/**
 * Test-only: the sample refund procedure's approved versions, built by the real pipeline (ground truth
 * → event log → `buildDraft` → `buildVersionSteps`), and the $720 demo item's status changes.
 * - v1: the 50 ground-truth cases. Two rule branches: Finance approval (Amount > 500) and Legal
 *   check (Account type = Enterprise).
 * - v2: those 50 plus the first "Simulate new work" batch (M3-05: 6 Enterprise cases skip the legal
 *   check), re-mined as Watch → Revise does. Finance approval stays a rule (11 of 11); Legal check
 *   becomes owner-decides (7 of 60), decided at Check or Finance approval: the live M3-GATE v2 shape.
 */
import { buildDraft } from '../discovery/draft';
import type { StepKey } from '../draft';
import type { ChangeRecord } from '../history';
import { STATUS_FIELD_ID, type FieldId, type IssueTypeId, type ProcedureId, type ProjectId, type RunId, type StatusId } from '../ids';
import { buildVersionSteps, type VersionSteps } from '../procedure/version';
import { groundTruthEventLog, type SampleIds } from './event-log';
import { SAMPLE_TOTAL } from './plan';
import { refundGroundTruth, type GroundTruthCase, type SampleActivity } from './refund-ground-truth';
import { simulateBatch } from './simulate';

export const SAMPLE_IDS: SampleIds = {
  projectId: '10300' as ProjectId,
  issueTypeId: '10206' as IssueTypeId,
  statusIds: {
    received: '10401' as StatusId,
    check: '10402' as StatusId,
    financeApproval: '10403' as StatusId,
    legalCheck: '10404' as StatusId,
    issueRefund: '10405' as StatusId,
    done: '10001' as StatusId,
  },
  amountFieldId: 'customfield_10900' as FieldId,
  accountTypeFieldId: 'customfield_10901' as FieldId,
  teamFieldId: 'customfield_10902' as FieldId,
  firstIssueId: 70000,
  t0: Date.UTC(2026, 11, 1),
};

export const sampleKey = (a: SampleActivity): StepKey => `status:${SAMPLE_IDS.statusIds[a]}` as StepKey;

function approve(truth: readonly GroundTruthCase[]): VersionSteps {
  const draft = buildDraft(groundTruthEventLog(truth, SAMPLE_IDS), { runId: 'run-sample' as RunId, procedureId: 'proc-sample' as ProcedureId });
  if (!('steps' in draft)) throw new Error(draft.kind);
  const built = buildVersionSteps(draft, { wording: {}, rejected: [] });
  if (!built.ok) throw new Error(built.error);
  return built.steps;
}

/** v1: approved from the 50 ground-truth cases with no edits. */
export const sampleV1 = (): VersionSteps => approve(refundGroundTruth());

/** v2: approved after the first simulated batch resolved (60 cases). */
export function sampleV2(): VersionSteps {
  const batch = simulateBatch(SAMPLE_TOTAL).map((c): GroundTruthCase => ({ index: c.index, amount: c.amount ?? 0, accountType: c.accountType ?? 'Business', rework: false, steps: c.steps }));
  return approve([...refundGroundTruth(), ...batch]);
}

/** Status change records for an open item that went through `activities`, one hour apart. */
export function sampleChanges(activities: readonly SampleActivity[]): ChangeRecord[] {
  return activities.map((a, i) => ({ at: SAMPLE_IDS.t0 + i * 3_600_000, fieldId: STATUS_FIELD_ID, toId: SAMPLE_IDS.statusIds[a], changeId: `demo-${i}` }));
}
