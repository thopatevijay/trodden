import { describe, expect, it } from 'vitest';
import { buildDraft } from '../discovery/draft';
import { replay } from '../conformance';
import type { FieldId, IssueTypeId, ProcedureId, ProjectId, RunId } from '../ids';
import { buildVersionSteps } from '../procedure/version';
import { groundTruthEventLog, type SampleIds } from './event-log';
import { planCase, SAMPLE_TOTAL } from './plan';
import { FINANCE_APPROVAL_OVER, refundGroundTruth, type GroundTruthCase } from './refund-ground-truth';
import { batchSeedOf, nextBatchSeed, SIMULATE_BATCH_SIZE, simulateBatch } from './simulate';

const skipsLegal = (steps: readonly { activity: string }[]): boolean => !steps.some((s) => s.activity === 'legalCheck');

describe('simulateBatch (M3-05 AC 1)', () => {
  const batch = simulateBatch(SAMPLE_TOTAL);

  it('gives 10 resolved refund cases at consecutive seed indexes from the batch seed', () => {
    expect(batch).toHaveLength(10);
    expect(batch.map((c) => c.index)).toEqual(Array.from({ length: 10 }, (_, i) => SAMPLE_TOTAL + i));
    expect(batch.every((c) => c.kind === 'refund' && c.resolved && c.steps[0]?.activity === 'received' && c.steps.at(-1)?.activity === 'done')).toBe(true);
  });

  it('exactly 6 skip the legal-check step, and all 6 are Enterprise (the rule still expects it)', () => {
    const skippers = batch.filter((c) => c.accountType === 'Enterprise' && skipsLegal(c.steps));
    expect(skippers).toHaveLength(6);
    expect(batch.filter((c) => c.accountType === 'Enterprise')).toHaveLength(6);
    expect(batch.filter((c) => c.steps.some((s) => s.activity === 'legalCheck'))).toHaveLength(0);
  });

  it('keeps the Amount branch: finance approval exactly when Amount > 500, amounts from the ground-truth bands', () => {
    for (const c of batch) {
      expect(c.steps.some((s) => s.activity === 'financeApproval')).toBe((c.amount ?? 0) > FINANCE_APPROVAL_OVER);
      expect(c.amount).toBeGreaterThanOrEqual(15);
      expect(c.amount).toBeLessThanOrEqual(2400);
    }
  });

  it('the same seed gives the same batch; another seed gives other cases with the same 6-of-10 shape', () => {
    expect(simulateBatch(SAMPLE_TOTAL)).toEqual(batch);
    const next = simulateBatch(nextBatchSeed(1, SAMPLE_TOTAL));
    expect(next[0]?.index).toBe(SAMPLE_TOTAL + 10);
    expect(next.filter((c) => skipsLegal(c.steps) && c.accountType === 'Enterprise')).toHaveLength(6);
  });

  it('planCase serves simulated indexes; batchSeedOf maps any index back to its batch', () => {
    expect(planCase(SAMPLE_TOTAL + 13)).toEqual(simulateBatch(SAMPLE_TOTAL + 10)[3]);
    expect(batchSeedOf(SAMPLE_TOTAL + 19, SAMPLE_TOTAL)).toBe(SAMPLE_TOTAL + 10);
    expect(nextBatchSeed(0, SAMPLE_TOTAL)).toBe(SAMPLE_TOTAL);
    expect(SIMULATE_BATCH_SIZE).toBe(10);
  });

  it('replayed against a version approved from the ground truth: 4 conforming, 6 exactly skipped:<legalCheckKey>', () => {
    const ids: SampleIds = {
      projectId: '10300' as ProjectId,
      issueTypeId: '10206' as IssueTypeId,
      statusIds: { received: '10401', check: '10402', financeApproval: '10403', legalCheck: '10404', issueRefund: '10405', done: '10001' } as unknown as SampleIds['statusIds'],
      amountFieldId: 'customfield_10900' as FieldId,
      accountTypeFieldId: 'customfield_10901' as FieldId,
      teamFieldId: 'customfield_10902' as FieldId,
      firstIssueId: 70000,
      t0: Date.UTC(2026, 11, 1),
    };
    const log = groundTruthEventLog(refundGroundTruth(), ids);
    const draft = buildDraft(log, { runId: 'run-s' as RunId, procedureId: 'proc-s' as ProcedureId });
    if (!('steps' in draft)) throw new Error(draft.kind);
    const v = buildVersionSteps(draft, { wording: {}, rejected: [] }, [...new Set(log.flatMap((c) => c.events.map((e) => e.activityId)))]);
    if (!v.ok) throw new Error(v.error);
    const asTruth: GroundTruthCase[] = batch.map((c) => ({ index: c.index, amount: c.amount ?? 0, accountType: c.accountType ?? 'Personal', rework: false, steps: c.steps }));
    const verdicts = groundTruthEventLog(asTruth, ids).map((c) => replay(c, v.steps));
    expect(verdicts.filter((r) => r.verdict === 'conforming')).toHaveLength(4);
    const deviating = verdicts.filter((r) => r.verdict === 'deviating');
    expect(deviating).toHaveLength(6);
    for (const r of deviating) expect(r.deviations.map((d) => d.key)).toEqual(['skipped:status:10404']);
  });
});
