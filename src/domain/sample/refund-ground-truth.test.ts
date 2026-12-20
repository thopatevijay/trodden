import { describe, expect, it } from 'vitest';
import { buildDraft } from '../discovery/draft';
import type { FieldId, IssueTypeId, ProcedureId, ProjectId, RunId, StatusId } from '../ids';
import { toPlain } from '../rules/condition';
import { groundTruthEventLog, type SampleIds } from './event-log';
import { DEMO_OTHER_INDEX, DEMO_REFUND_INDEX, SAMPLE_TOTAL, isComplete, planCase, reconcileStepsDone, remainingSteps, sampleKeyCandidates, samplePlan } from './plan';
import { FINANCE_APPROVAL_OVER, REFUND_EXPECTED, REFUND_SEED, RESERVED_STATUS_NAMES, SAMPLE_ACTIVITIES, SAMPLE_STATUSES, isReservedStatusName, looksLikeSampleStatus, refundGroundTruth, type GroundTruthCase } from './refund-ground-truth';

const has = (c: GroundTruthCase, activity: string): boolean => c.steps.some((s) => s.activity === activity);

describe('sample workflow statuses (owner decision 2026-12-15; renamed off the built-ins 2026-12-16)', () => {
  it('uses terse Jira-style names, unique, with only the final status in the Done category', () => {
    const names = SAMPLE_ACTIVITIES.map((a) => SAMPLE_STATUSES[a].name);
    expect(names).toEqual(['REQ IN', 'CHK-AMT', 'FIN APPR', 'LEGAL RVW', 'REFUND ISSUED', 'CASE CLOSED']);
    expect(new Set(names.map((n) => n.toLowerCase())).size).toBe(names.length);
    expect(SAMPLE_ACTIVITIES.filter((a) => SAMPLE_STATUSES[a].category === 'DONE')).toEqual(['done']);
    expect(SAMPLE_STATUSES.received.category).toBe('TODO');
  });

  it('no sample status name collides with a built-in or default Jira status, ignoring case', () => {
    expect(RESERVED_STATUS_NAMES).toEqual(['New', 'Open', 'To Do', 'In Progress', 'Done', 'Closed', 'Resolved', 'Reopened', 'Backlog', 'Selected for Development']);
    expect(SAMPLE_ACTIVITIES.filter((a) => isReservedStatusName(SAMPLE_STATUSES[a].name))).toEqual([]);
    for (const n of ['NEW', 'closed', ' Done ', 'to do', 'SELECTED FOR DEVELOPMENT']) expect(isReservedStatusName(n)).toBe(true);
    for (const n of ['REQ IN', 'CASE CLOSED', 'Newer']) expect(isReservedStatusName(n)).toBe(false);
  });

  it("removal recognises the sample's own statuses, never a built-in one", () => {
    expect(looksLikeSampleStatus({ name: 'Closed', description: 'trodden-sample' })).toBe(false);
    expect(looksLikeSampleStatus({ name: 'CLOSED', description: '' })).toBe(false);
    expect(looksLikeSampleStatus({ name: 'Waiting for support', description: '' })).toBe(false);
    expect(looksLikeSampleStatus({ name: 'Anything', description: 'Created by Trodden for its sample workspace (trodden-sample). Fictional data.' })).toBe(true);
    expect(looksLikeSampleStatus({ name: 'CASE CLOSED', description: '' })).toBe(true);
    expect(looksLikeSampleStatus({ name: 'REQ IN (TROD2)', description: '' })).toBe(true);
    expect(looksLikeSampleStatus({ name: 'CHK-AMT', description: '' })).toBe(true);
    expect(looksLikeSampleStatus({ name: 'Check order and amount', description: '' })).toBe(true);
  });
});

describe('refund ground truth (AC 1)', () => {
  const truth = refundGroundTruth();

  it('has 50 cases with the judges-guide counts', () => {
    expect(truth).toHaveLength(50);
    expect(truth.map((c) => c.index)).toEqual([...Array(50).keys()]);
    const finance = truth.filter((c) => has(c, 'financeApproval'));
    expect(finance).toHaveLength(REFUND_EXPECTED.financeApproval);
    expect(finance).toEqual(truth.filter((c) => c.amount > FINANCE_APPROVAL_OVER));
    const legal = truth.filter((c) => has(c, 'legalCheck'));
    expect(legal).toHaveLength(REFUND_EXPECTED.legalCheck);
    expect(legal).toEqual(truth.filter((c) => c.accountType === 'Enterprise'));
    expect(truth.filter((c) => c.amount < 100)).toHaveLength(REFUND_EXPECTED.under100);
    expect(truth.filter((c) => c.rework)).toHaveLength(REFUND_EXPECTED.rework);
  });

  it('every case follows the spine with the right team at each step; rework reopens after Done', () => {
    for (const c of truth) {
      const acts = c.steps.map((s) => s.activity);
      const firstPass = acts.slice(0, acts.indexOf('done') + 1);
      expect(firstPass.filter((a) => a !== 'financeApproval' && a !== 'legalCheck')).toEqual(['received', 'check', 'issueRefund', 'done']);
      expect(acts.slice(firstPass.length)).toEqual(c.rework ? ['check', 'issueRefund', 'done'] : []);
      for (const s of c.steps) {
        const team = { received: 'Support', check: 'Support', financeApproval: 'Finance approvals', legalCheck: 'Legal ops', issueRefund: 'Finance', done: 'Finance' }[s.activity];
        expect(s.team).toBe(team);
      }
      for (let i = 1; i < acts.length; i++) expect(acts[i]).not.toBe(acts[i - 1]);
    }
  });

  it('the same seed gives deep-equal output; another seed keeps the counts', () => {
    expect(refundGroundTruth(REFUND_SEED)).toEqual(truth);
    const other = refundGroundTruth(7);
    expect(other).not.toEqual(truth);
    expect(other.filter((c) => c.amount > 500)).toHaveLength(9);
    expect(other.filter((c) => c.accountType === 'Enterprise')).toHaveLength(7);
  });
});

describe('seed plan', () => {
  it('appends the two unresolved demo items', () => {
    const plan = samplePlan();
    expect(plan).toHaveLength(SAMPLE_TOTAL);
    expect(plan.filter((p) => p.resolved)).toHaveLength(50);
    const demo = planCase(DEMO_REFUND_INDEX);
    expect(demo).toMatchObject({ kind: 'refund', amount: 720, accountType: 'Enterprise', resolved: false });
    expect(demo?.steps.at(-1)?.activity).not.toBe('done');
    expect(planCase(DEMO_OTHER_INDEX)).toMatchObject({ kind: 'other', summary: 'Vendor payment exception', resolved: false });
    expect(planCase(SAMPLE_TOTAL)).toMatchObject({ index: SAMPLE_TOTAL, kind: 'refund', resolved: true }); // simulated work (M3-05)
    expect(planCase(1.5)).toBeNull();
    expect(planCase(-1)).toBeNull();
  });

  it('labels each summary with its seed index, never a bare "case N" a reader pairs with the issue key (BL-01 7883510607)', () => {
    // Issues are created concurrently, so TROD-5 can hold seed 4: a bare "(case 4)" beside TROD-5 reads as a mismatch.
    const all = [...samplePlan(), ...Array.from({ length: 10 }, (_, i) => planCase(SAMPLE_TOTAL + i))];
    for (const spec of all) expect(spec?.summary).not.toMatch(/\bcase \d/);
    expect(planCase(3)?.summary).toMatch(/\(sample seed #4\)$/);
    expect(planCase(SAMPLE_TOTAL)?.summary).toBe(`Refund over policy limit (new sample, seed #${SAMPLE_TOTAL + 1})`);
  });

  it('resumes from stepsDone and reconciles a transition made before a crash', () => {
    const spec = planCase(0);
    if (spec === null) throw new Error('no spec');
    expect(remainingSteps(spec, 0)).toEqual(spec.steps.slice(1));
    expect(remainingSteps(spec, 2)).toEqual(spec.steps.slice(3));
    expect(isComplete(spec, spec.steps.length - 1)).toBe(true);
    expect(isComplete(spec, spec.steps.length - 2)).toBe(false);
    expect(reconcileStepsDone(spec, 0, spec.steps[1]?.activity ?? null)).toBe(1);
    expect(reconcileStepsDone(spec, 0, 'received')).toBe(0);
  });

  it('tries TROD, then TROD2 … TROD9', () => {
    expect(sampleKeyCandidates()).toEqual(['TROD', 'TROD2', 'TROD3', 'TROD4', 'TROD5', 'TROD6', 'TROD7', 'TROD8', 'TROD9']);
  });
});

describe('buildDraft on the ground truth (AC 2)', () => {
  const ids: SampleIds = {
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
  const draft = buildDraft(groundTruthEventLog(refundGroundTruth(), ids), { runId: 'run-s' as RunId, procedureId: 'proc-s' as ProcedureId });

  it('returns the spine received → check → issueRefund → done (by status ID)', () => {
    if (!('steps' in draft)) throw new Error(draft.kind);
    expect(draft.N).toBe(50);
    const spine = draft.steps.filter((s) => s.support.n === 50).map((s) => s.activityId);
    expect(spine).toEqual(['status:10401', 'status:10402', 'status:10405', 'status:10001']);
  });

  it('explains financeApproval by amount gt 500 (9 of 9) and legalCheck by Enterprise (7 of 7)', () => {
    if (!('steps' in draft)) throw new Error(draft.kind);
    const byStep = new Map(draft.branches.map((b) => [b.activityId, b]));
    const finance = byStep.get('status:10403' as never);
    const legal = byStep.get('status:10404' as never);
    expect(finance?.kind === 'rule' && finance.rule).toEqual({ fieldId: 'customfield_10900', op: 'gt', value: 500 });
    expect(finance?.kind === 'rule' && finance.support).toEqual({ n: 9, N: 9 });
    expect(legal?.kind === 'rule' && legal.rule).toEqual({ fieldId: 'customfield_10901', op: 'eq', value: 'Enterprise' });
    expect(legal?.kind === 'rule' && legal.support).toEqual({ n: 7, N: 7 });
    if (finance?.kind === 'rule' && legal?.kind === 'rule') {
      expect(toPlain(finance.rule, { customfield_10900: 'Amount' })).toBe('Amount > 500');
      expect(toPlain(legal.rule, { customfield_10901: 'Account type' })).toBe('Account type = Enterprise');
    }
  });

  it('takes each step team from the Team field set before the transition', () => {
    if (!('steps' in draft)) throw new Error(draft.kind);
    const team = Object.fromEntries(draft.steps.map((s) => [s.activityId, s.team]));
    expect(team).toMatchObject({ 'status:10402': 'Support', 'status:10403': 'Finance approvals', 'status:10404': 'Legal ops', 'status:10405': 'Finance' });
  });
});
