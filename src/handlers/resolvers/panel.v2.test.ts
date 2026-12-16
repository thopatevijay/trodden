import { describe, expect, it, vi } from 'vitest';
import type { PanelIssue } from '../../adapters/jira/panelIssue';
import type { PanelProcedure } from '../../adapters/sql/panel';
import type { IssueId, ProcedureId } from '../../domain/ids';
import type { VersionSteps } from '../../domain/procedure/version';
import { caseCheck, renderedByKey, renderProcedure } from '../../domain/render/procedure';
import type { SampleActivity } from '../../domain/sample/refund-ground-truth';
import { SAMPLE_IDS, sampleChanges, sampleKey, sampleV1, sampleV2 } from '../../domain/sample/testkit';
import { viewOf } from './panel';

vi.mock('@forge/api', () => ({ default: {}, assumeTrustedRoute: (p: string) => p, route: () => '' }));
vi.mock('@forge/sql', () => ({ sql: {}, migrationRunner: {} }));
vi.mock('@forge/events', () => ({ Queue: class {} }));
vi.mock('@forge/kvs', () => ({ kvs: {} }));

/**
 * M3-GATE run 1 (reopened M2-12, #30): after Watch → Revise → approve v2, the panel on the $720 demo
 * item showed "step 2 of 5", offered Finance approval as an owner's option and counted it "of 60",
 * while MCP / skill.md / the agent served 6 steps with Finance approval 11 of 11. The v2 here is the
 * live shape, built by the real pipeline from the sample ground truth plus the simulated batch.
 */
const ISSUE = '70051' as IssueId;
const NAMES: Record<SampleActivity, string> = { received: 'Received', check: 'Check', financeApproval: 'Finance approval', legalCheck: 'Legal review', issueRefund: 'Refund issued', done: 'Closed' };
const statusNames = Object.fromEntries(Object.entries(SAMPLE_IDS.statusIds).map(([a, id]) => [id, NAMES[a as SampleActivity]]));

function issue(amount: number, accountType: string, path: readonly SampleActivity[]): PanelIssue {
  const last = path.at(-1) ?? 'received';
  const { amountFieldId: amt, accountTypeFieldId: acct } = SAMPLE_IDS;
  return {
    projectId: SAMPLE_IDS.projectId,
    issueTypeId: SAMPLE_IDS.issueTypeId,
    status: { id: SAMPLE_IDS.statusIds[last], name: NAMES[last] },
    statusNames,
    changes: sampleChanges(path),
    attributes: { [amt]: amount, [acct]: accountType },
    display: { [amt]: { field: 'Amount', value: String(amount) }, [acct]: { field: 'Account type', value: accountType } },
  };
}

const procedure = (steps: VersionSteps, n: number): PanelProcedure => ({ id: 'proc-s' as ProcedureId, current: { n, steps }, retired: false, driftOpen: 0 });
const served = (steps: VersionSteps) => renderProcedure({ n: 2, steps, approvedAt: 0, fromCases: 60 }, { title: 'Refund over policy limit', projectKey: 'TROD', statuses: {}, fields: {}, approver: null }, { showNames: false });
const k = sampleKey;
/** "Now: step x of y" as the panel shows it: the current row's served number of the served step count. */
const nowOf = (view: ReturnType<typeof viewOf>): [number | undefined, number] => [view.steps.find((s) => s.key === view.position?.current)?.number, view.stepCount];
const DEMO_AT_CHECK: SampleActivity[] = ['received', 'check'];

describe('the v2 shape (precondition): one rule branch plus one owner-decides branch', () => {
  it('Finance approval is a rule decided at Check (11 of 11); Legal review is owner-decides at Check or Finance approval (7 of 60)', () => {
    const v2 = sampleV2();
    expect(v2.branches.map((b) => [b.step, b.kind, b.decisionPoints])).toEqual([
      [k('financeApproval'), 'rule', [k('check')]],
      [k('legalCheck'), 'owner-decides', [k('check'), k('financeApproval')]],
    ]);
    expect(served(v2).steps.map((s) => [s.number, s.ownerDecides, s.condition !== null, s.n, s.N])).toEqual([
      [1, false, false, 60, 60],
      [2, false, false, 60, 60],
      [3, false, true, 11, 11],
      [4, true, false, 7, 60],
      [5, false, false, 60, 60],
      [6, false, false, 60, 60],
    ]);
  });
});

describe('panel on v2: the $720 Enterprise demo item at Check', () => {
  const v2 = sampleV2();
  const view = viewOf(procedure(v2, 2), issue(720, 'Enterprise', DEMO_AT_CHECK), ISSUE);
  const m = served(v2);

  it('lists the same 6 steps, in the same order, with the same counts as the served render', () => {
    const byKey = renderedByKey(v2, m);
    expect(view.steps).toHaveLength(m.steps.length);
    expect(view.steps.map((s) => s.key)).toEqual([...byKey.keys()]);
    expect(view.steps.map((s) => [s.support.n, s.support.N])).toEqual(m.steps.map((s) => [s.n, s.N]));
    expect(view.steps.map((s) => s.ownerDecides)).toEqual(m.steps.map((s) => s.ownerDecides));
    expect(view.steps.map((s) => s.number)).toEqual(m.steps.map((s) => s.number));
    expect(view.stepCount).toBe(m.steps.length);
  });

  it('Finance approval is its own step under its condition (11 of 11, because Amount is 720), never an owner option', () => {
    expect(view.split).toBeNull();
    const finance = view.steps.find((s) => s.key === k('financeApproval'));
    expect(finance).toMatchObject({ label: 'Finance approval', ownerDecides: false, support: { n: 11, N: 11 }, because: [{ field: 'Amount', value: '720', op: 'gt', threshold: '500' }] });
    expect(view.steps.find((s) => s.key === k('legalCheck'))).toMatchObject({ label: 'Legal review', ownerDecides: true, because: null, support: { n: 7, N: 60 } });
  });

  it('the owner-decides row ahead names both arms with their counts at its decision point (review #118: 2 of 11 or 9 of 11)', () => {
    const legal = view.steps.find((s) => s.key === k('legalCheck'));
    expect(legal?.ahead?.reached).toBe(11);
    expect(legal?.ahead?.at?.key).toBe(k('financeApproval')); // the decision point leads the arms line
    expect(legal?.ahead?.options.map((o) => [o.step.label, o.taken])).toEqual([['Legal review', 2], ['Refund issued', 9]]);
    expect(legal?.ahead?.others).toEqual([]);
    expect(view.steps.filter((s) => s.ahead !== undefined)).toHaveLength(1);
  });

  it('"Now: step 2 of 6" and Next = Finance approval, as check-case says', () => {
    const c = caseCheck(v2, m, view.position ?? { completed: [], skipped: [], applicable: [] }, 'TROD-51');
    const at = view.steps.findIndex((s) => s.key === view.position?.current);
    expect(nowOf(view)).toEqual([2, 6]);
    expect(c.currentStep?.number).toBe(2);
    expect(view.steps[at + 1]?.key).toBe(k('financeApproval'));
    expect(c.nextStep?.number).toBe(view.steps[at + 1]?.number);
  });
});

describe('panel on v2: the owner-decides split where it really is next', () => {
  const v2 = sampleV2();
  const edges = (from: SampleActivity) => Object.fromEntries((v2.graph?.edges ?? []).filter((e) => e.from === k(from)).map((e) => [e.to, e.cases]));

  it('$720 at Finance approval: Owner decides Legal review (2 of 11) or Refund issued (9 of 11); Legal review shows only there', () => {
    const view = viewOf(procedure(v2, 2), issue(720, 'Enterprise', [...DEMO_AT_CHECK, 'financeApproval']), ISSUE);
    expect(view.split?.reached).toBe(11);
    expect(view.split?.options.map((o) => [o.step.key, o.taken])).toEqual([[k('legalCheck'), edges('financeApproval')[k('legalCheck')]], [k('issueRefund'), edges('financeApproval')[k('issueRefund')]]]);
    expect(view.split?.options.map((o) => o.taken)).toEqual([2, 9]);
    // Owner decision (#118): y is always the served count; a pending owner choice never lowers it.
    expect(nowOf(view)).toEqual([3, 6]);
    expect(view.split?.options.map((o) => o.step.number)).toEqual([4, 5]);
    expect(view.split?.others).toEqual([]);
    expect(view.steps.map((s) => s.key)).toEqual([k('received'), k('check'), k('financeApproval'), k('issueRefund'), k('done')]);
  });

  it('$50 Business at Check: Finance approval does not apply; Owner decides Legal review (5 of 60) or Refund issued (44 of 60)', () => {
    const view = viewOf(procedure(v2, 2), issue(50, 'Business', DEMO_AT_CHECK), ISSUE);
    expect(view.split?.options.map((o) => [o.step.key, o.taken])).toEqual([[k('legalCheck'), 5], [k('issueRefund'), 44]]);
    expect(view.split?.reached).toBe(60);
    // Finance approval doesn't apply: a muted row naming why, so "of 6" is visibly accounted for.
    expect(view.steps.map((s) => s.key)).toEqual([k('received'), k('check'), k('financeApproval'), k('issueRefund'), k('done')]);
    expect(view.steps.find((s) => s.key === k('financeApproval'))).toMatchObject({ notApplicable: [{ field: 'Amount', value: '50' }], because: null });
    expect(view.steps.filter((s) => s.notApplicable !== undefined)).toHaveLength(1);
    expect(nowOf(view)).toEqual([2, 6]);
    // 5 + 44 of 60: the other 11 went to Finance approval, counted from the version graph, not subtracted.
    expect(view.split?.others.map((o) => [o.step.key, o.taken])).toEqual([[k('financeApproval'), 11]]);
  });

  it('past the split without Legal review: the owner decided against it, so it is no longer a row', () => {
    const view = viewOf(procedure(v2, 2), issue(720, 'Enterprise', [...DEMO_AT_CHECK, 'financeApproval', 'issueRefund']), ISSUE);
    expect(view.split).toBeNull();
    expect(view.steps.map((s) => s.key)).toEqual([k('received'), k('check'), k('financeApproval'), k('issueRefund'), k('done')]);
    expect(view.position?.skipped).toEqual([]);
    expect(nowOf(view)).toEqual([5, 6]);
  });
});

describe('panel on v1 (two rule branches) is unchanged', () => {
  it('$720 Enterprise at Check: 6 steps, both branches by rule with their own counts and because lines, no split', () => {
    const v1 = sampleV1();
    const view = viewOf(procedure(v1, 1), issue(720, 'Enterprise', DEMO_AT_CHECK), ISSUE);
    const m = served(v1);
    expect(view.split).toBeNull();
    expect(view.steps.map((s) => s.key)).toEqual([k('received'), k('check'), k('financeApproval'), k('legalCheck'), k('issueRefund'), k('done')]);
    expect(view.steps.map((s) => [s.support.n, s.support.N])).toEqual(m.steps.map((s) => [s.n, s.N]));
    expect(view.steps.find((s) => s.key === k('financeApproval'))).toMatchObject({ support: { n: 9, N: 9 }, because: [{ field: 'Amount', value: '720' }] });
    expect(view.steps.find((s) => s.key === k('legalCheck'))).toMatchObject({ support: { n: 7, N: 7 }, because: [{ field: 'Account type', value: 'Enterprise' }] });
    expect(nowOf(view)).toEqual([2, 6]);
  });
});

describe('accepted activities (#112, ADR-0032) on v2', () => {
  it('render under their anchor step, including an undecided owner-decides step', () => {
    const a = (label: string, after: SampleActivity) => ({ label, afterStepKey: k(after), quote: 'q', sources: [{ issueId: ISSUE, commentId: '1', start: 0, end: 1 }], cases: 3 });
    const v2 = { ...sampleV2(), accepted: [a('Confirm the bank details', 'check'), a('Log the contract clause', 'legalCheck')] } as unknown as VersionSteps;
    const view = viewOf(procedure(v2, 2), issue(720, 'Enterprise', DEMO_AT_CHECK), ISSUE);
    expect(view.steps.filter((s) => s.alsoDone !== undefined).map((s) => [s.key, s.alsoDone])).toEqual([
      [k('check'), [{ label: 'Confirm the bank details', cases: 3 }]],
      [k('legalCheck'), [{ label: 'Log the contract clause', cases: 3 }]],
    ]);
    expect(view.steps).toHaveLength(6);
  });
});
