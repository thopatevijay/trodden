import { describe, expect, it } from 'vitest';
import { buildDraft } from '../discovery/draft';
import type { StepKey } from '../draft';
import type { Event } from '../history';
import type { ActivityId, FieldId, IssueTypeId, ProcedureId, ProjectId, RunId, StatusId } from '../ids';
import { buildVersionSteps, type VersionSteps } from '../procedure/version';
import { groundTruthEventLog, type SampleIds } from '../sample/event-log';
import { refundGroundTruth, stepsFor, type AccountType, type GroundTruthCase, type SampleActivity } from '../sample/refund-ground-truth';
import { orderedSteps, position, splitOptions } from './position';

/** The M2-04 ground truth (50 refund cases) as discovery reads it, approved as v1 with no edits. */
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
const key = (a: SampleActivity): StepKey => `status:${ids.statusIds[a]}` as StepKey;

function approvedV1(): VersionSteps {
  const draft = buildDraft(groundTruthEventLog(refundGroundTruth(), ids), { runId: 'run-s' as RunId, procedureId: 'proc-s' as ProcedureId });
  if (!('steps' in draft)) throw new Error(draft.kind);
  const built = buildVersionSteps(draft, { wording: {}, rejected: [] });
  if (!built.ok) throw new Error(built.error);
  return built.steps;
}
const v1 = approvedV1();

/** An unresolved item that has gone through the first `upTo` steps of its ground-truth path. */
function item(amount: number, accountType: AccountType, upTo: number, rework = false) {
  const truth: GroundTruthCase = { index: 0, amount, accountType, rework, steps: stepsFor(amount, accountType, rework).slice(0, upTo) };
  const [c] = groundTruthEventLog([truth], ids);
  if (c === undefined) throw new Error('no case');
  return c;
}

describe('orderedSteps', () => {
  it('puts each branch step after its decision points: Received, Check, Finance, Legal, Issue refund, Done', () => {
    expect(v1.steps.map((s) => s.key).slice(0, 4)).toEqual([key('received'), key('check'), key('issueRefund'), key('done')]);
    expect(orderedSteps(v1)).toEqual([key('received'), key('check'), key('financeApproval'), key('legalCheck'), key('issueRefund'), key('done')]);
  });
});

describe('position() on the M2-04 ground-truth shapes (AC 1)', () => {
  it('a $720 Enterprise case at "Check order and amount": current = that step, Finance approval and Legal check applicable', () => {
    const c = item(720, 'Enterprise', 2);
    const p = position(v1, c.events, c.attributes);
    expect(p.current).toBe(key('check'));
    expect(p.applicable).toContain(key('financeApproval'));
    expect(p.applicable).toContain(key('legalCheck'));
    expect(p.applicable).toHaveLength(6);
    expect(p.applicable.indexOf(key('check')) + 1).toBe(2); // "step 2 of 6"
    expect(p.completed).toEqual([key('received')]);
    expect(p.skipped).toEqual([]);
    expect(p.unknownActivity).toBeUndefined();
  });

  it('a $50 non-Enterprise case has exactly 2 fewer applicable steps than the $720 case', () => {
    const big = item(720, 'Enterprise', 2);
    const small = item(50, 'Business', 2);
    const pBig = position(v1, big.events, big.attributes);
    const pSmall = position(v1, small.events, small.attributes);
    expect(pBig.applicable.length - pSmall.applicable.length).toBe(2);
    expect(pSmall.applicable).toEqual([key('received'), key('check'), key('issueRefund'), key('done')]);
  });

  it('an unknown status ID sets unknownActivity, with no skipped steps and no current step', () => {
    const c = item(720, 'Enterprise', 2);
    const unknown: Event = { activityId: 'status:19999' as ActivityId, at: (c.events.at(-1)?.at ?? 0) + 1, team: null, source: 'status', seq: c.events.length };
    const p = position(v1, [...c.events, unknown], c.attributes);
    expect(p.unknownActivity).toBe('status:19999');
    expect(p.skipped).toEqual([]);
    expect(p.current).toBeUndefined();
    expect(p.completed).toEqual([key('received'), key('check')]);
  });
});

describe('position() semantics', () => {
  it('a step jumped over is reported as skipped (not done yet), in process order', () => {
    const c = item(720, 'Enterprise', 2);
    const jump: Event = { activityId: key('issueRefund') as string as ActivityId, at: (c.events.at(-1)?.at ?? 0) + 1, team: null, source: 'status', seq: c.events.length };
    const p = position(v1, [...c.events, jump], c.attributes);
    expect(p.current).toBe(key('issueRefund'));
    expect(p.skipped).toEqual([key('financeApproval'), key('legalCheck')]);
    expect(p.completed).toEqual([key('received'), key('check')]);
  });

  it('a step the item went through applies even when its rule does not hold', () => {
    const c = item(720, 'Enterprise', 4);
    const p = position(v1, c.events, { ...c.attributes, customfield_10900: 50 });
    expect(p.current).toBe(key('legalCheck'));
    expect(p.applicable).toContain(key('financeApproval'));
  });

  it('rework: back at Check after Done, the later steps are upcoming again', () => {
    const c = item(50, 'Personal', 5, true);
    const p = position(v1, c.events, c.attributes);
    expect(p.current).toBe(key('check'));
    expect(p.completed).toEqual([key('received')]);
    expect(p.skipped).toEqual([]);
  });

  it('no events: no current step and nothing completed', () => {
    expect(position(v1, [], {})).toEqual({ completed: [], skipped: [], applicable: [key('received'), key('check'), key('issueRefund'), key('done')] });
  });

  it('an owner-decides step applies only once the item has gone through it; events are read in seq order', () => {
    const fin = v1.branches.find((b) => b.step === key('financeApproval'));
    if (fin === undefined) throw new Error('no branch');
    const ownerDecides: VersionSteps = { ...v1, branches: v1.branches.map((b) => (b === fin ? { kind: 'owner-decides', step: b.step, activityId: b.activityId, decisionPoints: b.decisionPoints, taken: 9, of: 50, evidenceKeys: [] } : b)) };
    const c = item(720, 'Enterprise', 3);
    expect(position(ownerDecides, c.events.slice(0, 2), c.attributes).applicable).not.toContain(key('financeApproval'));
    const p = position(ownerDecides, [...c.events].reverse(), c.attributes);
    expect(p.current).toBe(key('financeApproval'));
    expect(p.applicable).toContain(key('financeApproval'));
  });
});

describe('splitOptions(): per-option counts of an owner-decides split, from the event log', () => {
  /** v1 with Finance approval turned into "owner decides" (same decision point, same evidence). */
  function withOwnerDecides(): VersionSteps {
    return { ...v1, branches: v1.branches.map((b) => (b.step === key('financeApproval') ? { kind: 'owner-decides', step: b.step, activityId: b.activityId, decisionPoints: b.decisionPoints, taken: 9, of: 50, evidenceKeys: [] } : b)) };
  }

  it('the version graph keeps edge counts: distinct cases per direct transition (M2-04: Check → 9 / 5 / 36)', () => {
    const out = (from: SampleActivity) => (v1.graph?.edges ?? []).filter((e) => e.from === key(from)).map((e) => [e.to, e.cases]);
    expect(out('check')).toEqual(expect.arrayContaining([[key('financeApproval'), 9], [key('legalCheck'), 5], [key('issueRefund'), 36]]));
  });

  it('a $720 Enterprise case at Check: Finance approval 9 of 50 and Legal check 5 of 50, each taken of reached', () => {
    const v = withOwnerDecides();
    const c = item(720, 'Enterprise', 2);
    const split = splitOptions(v, position(v, c.events, c.attributes));
    expect(split).toEqual({ at: key('check'), reached: 50, options: [{ key: key('financeApproval'), taken: 9 }, { key: key('legalCheck'), taken: 5 }], others: [{ key: key('issueRefund'), taken: 36 }] }); // the rest, from the edge Check → Issue refund
  });

  it('a $50 case at Check: Finance approval 9 of 50 and Issue refund 36 of 50', () => {
    const v = withOwnerDecides();
    const c = item(50, 'Business', 2);
    expect(splitOptions(v, position(v, c.events, c.attributes))?.options).toEqual([{ key: key('financeApproval'), taken: 9 }, { key: key('issueRefund'), taken: 36 }]);
  });

  it('no split once taken, at another step, or for rule branches; null counts for a version without edges', () => {
    const v = withOwnerDecides();
    const c = item(720, 'Enterprise', 3);
    expect(splitOptions(v, position(v, c.events, c.attributes))).toBeNull();
    const atCheck = item(720, 'Enterprise', 2);
    expect(splitOptions(v1, position(v1, atCheck.events, atCheck.attributes))).toBeNull();
    const old: VersionSteps = { ...v, graph: { activities: v.graph?.activities ?? [], edges: (v.graph?.edges ?? []).map((e) => ({ from: e.from, to: e.to })) } };
    expect(splitOptions(old, position(old, atCheck.events, atCheck.attributes))?.options.map((o) => o.taken)).toEqual([null, null]);
  });
});

