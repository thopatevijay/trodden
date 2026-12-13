import { describe, expect, it } from 'vitest';
import { buildDraft } from '../discovery/draft';
import type { Draft } from '../draft';
import type { FieldId, IssueId, IssueTypeId, ProcedureId, ProjectId, RunId } from '../ids';
import { HOUR, makeCase, repeat } from '../mining/testkit';
import { buildVersionSteps, type VersionSteps } from '../procedure/version';
import { groundTruthEventLog, type SampleIds } from '../sample/event-log';
import { refundGroundTruth, type GroundTruthCase } from '../sample/refund-ground-truth';
import { conformanceRate } from './rate';
import { replay, stepRanks } from './replay';

/** A version approved from a draft, with every observed activity of the log (as approval stores it). */
function approve(draft: Draft | { kind: string }, observed: readonly string[] = []): VersionSteps {
  if (!('steps' in draft)) throw new Error(draft.kind);
  const v = buildVersionSteps(draft, { wording: {}, rejected: [] }, observed as never);
  if (!v.ok) throw new Error(v.error);
  return v.steps;
}

/**
 * A hand-built log: spine 1 → 2 → 3 → 9 (40 cases); 4 is a rule branch (Amount > 475, the midpoint, 10 cases) between
 * 2 and 3; activity 7 is observed once and filtered out (below max(2, 5%) of 2's outgoing cases).
 */
const AMOUNT = 'customfield_10900' as FieldId;
const LOG = [
  ...repeat(1, 28, ['1', '2', '3', '9'], { [AMOUNT]: 50 }),
  ...repeat(100, 10, ['1', '2', '4', '3', '9'], { [AMOUNT]: 900 }),
  ...repeat(200, 1, ['1', '2', '7', '3', '9'], { [AMOUNT]: 40 }),
];
const V = approve(buildDraft(LOG, { runId: 'run-1' as RunId, procedureId: 'p-1' as ProcedureId }), ['status:7']);
const low = { [AMOUNT]: 50 };
const high = { [AMOUNT]: 900 };

describe('replay (hand-built version)', () => {
  it('the version: spine 1-2-3-9, rule branch 4 on Amount > 475, 7 observed but not a step', () => {
    expect(V.steps.map((s) => s.key)).toEqual(['status:1', 'status:2', 'status:3', 'status:9', 'status:4']);
    expect(V.branches).toMatchObject([{ step: 'status:4', kind: 'rule', rule: { fieldId: AMOUNT, op: 'gt', value: 475 } }]);
    expect(V.graph?.activities).toEqual(['status:1', 'status:2', 'status:3', 'status:4', 'status:7', 'status:9']);
    expect([...stepRanks(V).entries()]).toEqual([['status:1', 0], ['status:2', 1], ['status:4', 2], ['status:3', 3], ['status:9', 4]]);
  });

  it('conforming: the spine under the threshold, and the branch over it', () => {
    expect(replay(makeCase(900, ['1', '2', '3', '9'], low), V)).toEqual({ verdict: 'conforming', deviations: [], unknownActivities: [] });
    expect(replay(makeCase(901, ['1', '2', '4', '3', '9'], high), V).verdict).toBe('conforming');
  });

  it('a skipped spine step gives exactly skipped:<stepKey>', () => {
    expect(replay(makeCase(902, ['1', '3', '9'], low), V)).toEqual({ verdict: 'deviating', deviations: [{ kind: 'skipped', key: 'skipped:status:2', ref: 'status:2' }], unknownActivities: [] });
  });

  it('a branch step skipped although its condition holds is skipped:<stepKey>', () => {
    expect(replay(makeCase(903, ['1', '2', '3', '9'], high), V).deviations.map((d) => d.key)).toEqual(['skipped:status:4']);
  });

  it('an extra activity (observed, filtered out of the version) gives extra:<activityId>', () => {
    expect(replay(makeCase(904, ['1', '2', '7', '3', '9'], low), V).deviations.map((d) => d.key)).toEqual(['extra:status:7']);
  });

  it('order: a step after a later step gives order:<stepKey>, and nothing else', () => {
    expect(replay(makeCase(905, ['1', '3', '2', '9'], low), V).deviations.map((d) => d.key)).toEqual(['order:status:2']);
  });

  it('a wrong branch: the branch taken although its condition does not hold gives wrong_branch:<branchId>', () => {
    expect(replay(makeCase(906, ['1', '2', '4', '3', '9'], low), V).deviations).toEqual([{ kind: 'wrong_branch', key: 'wrong_branch:status:4', ref: 'status:4' }]);
  });

  it('a missing attribute never matches a rule: the branch is not expected', () => {
    expect(replay(makeCase(907, ['1', '2', '3', '9']), V).verdict).toBe('conforming');
  });

  it('rework collapses as in mining: a reopen back to 2 and a quick flip are not deviations', () => {
    const reopened = makeCase(908, ['1', '2', '3', '9', { s: '2', at: 5 * HOUR }, { s: '3', at: 6 * HOUR }, { s: '9', at: 7 * HOUR }], low);
    expect(replay(reopened, V)).toEqual({ verdict: 'conforming', deviations: [], unknownActivities: [] });
    const flip = makeCase(909, ['1', '2', { s: '3', at: 2 * HOUR }, { s: '2', at: 2 * HOUR + 60_000 }, { s: '3', at: 2 * HOUR + 120_000 }, { s: '9', at: 3 * HOUR }], low);
    expect(replay(flip, V).verdict).toBe('conforming');
  });

  it('an unknown status gives workflow_changed with the unknown IDs and no deviations', () => {
    expect(replay(makeCase(910, ['1', '5', '9'], low), V)).toEqual({ verdict: 'workflow_changed', deviations: [], unknownActivities: ['status:5'] });
  });

  it('several deviations are sorted by key and each appears once', () => {
    const r = replay(makeCase(911, ['1', '7', '9', '3', '7'], low), V);
    expect(r.deviations.map((d) => d.key)).toEqual(['extra:status:7', 'order:status:3', 'skipped:status:2']);
  });

  it('an owner-decides branch step is neither expected nor extra', () => {
    const od: VersionSteps = { ...V, branches: [{ kind: 'owner-decides', step: 'status:4' as never, activityId: 'status:4' as never, decisionPoints: [], taken: 10, of: 40, evidenceKeys: [] }] };
    expect(replay(makeCase(912, ['1', '2', '3', '9'], high), od).verdict).toBe('conforming');
    expect(replay(makeCase(913, ['1', '2', '4', '3', '9'], low), od).verdict).toBe('conforming');
  });

  it('a step the owner rejected is extra when taken; a version without a graph knows only its steps and rejected steps', () => {
    const rejected = buildVersionSteps(buildDraft(LOG, { runId: 'run-1' as RunId, procedureId: 'p-1' as ProcedureId }) as Draft, { wording: {}, rejected: ['status:4'] });
    if (!rejected.ok) throw new Error(rejected.error);
    expect(replay(makeCase(914, ['1', '2', '4', '3', '9'], high), rejected.steps).deviations.map((d) => d.key)).toEqual(['extra:status:4']);
    const legacy: VersionSteps = { ...V };
    delete (legacy as { graph?: unknown }).graph;
    expect(replay(makeCase(915, ['1', '2', '7', '3', '9'], low), legacy)).toMatchObject({ verdict: 'workflow_changed', unknownActivities: ['status:7'] });
    expect(replay(makeCase(916, ['1', '3', '2', '9'], low), legacy).deviations.map((d) => d.key)).toEqual(['order:status:2']);
  });
});

describe('conformanceRate', () => {
  it('is conforming ÷ checked, excluding workflow_changed', () => {
    expect(conformanceRate(['conforming', 'conforming', 'conforming', 'deviating', 'workflow_changed', 'workflow_changed'])).toEqual({ conforming: 3, checked: 4, workflowChanged: 2, rate: 0.75 });
  });
  it('is null before any check counts, even with workflow_changed checks', () => {
    expect(conformanceRate(['workflow_changed']).rate).toBeNull();
    expect(conformanceRate([]).rate).toBeNull();
  });
});

describe('replay over the M2-04 ground truth (AC 2)', () => {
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
  const truth = refundGroundTruth();
  const log = groundTruthEventLog(truth, ids);
  const observed = [...new Set(log.flatMap((c) => c.events.map((e) => e.activityId)))];
  const version = approve(buildDraft(log, { runId: 'run-s' as RunId, procedureId: 'proc-s' as ProcedureId }), observed);
  const LEGAL = 'status:10404';

  it('gives 100% conforming on all 50 cases, rework cases included', () => {
    const results = log.map((c) => replay(c, version));
    expect(results.filter((r) => r.verdict === 'conforming')).toHaveLength(50);
    expect(conformanceRate(results.map((r) => r.verdict)).rate).toBe(1);
    expect(truth.filter((t) => t.rework)).toHaveLength(3);
  });

  it('removing the legal-check step from an Enterprise case gives exactly skipped:<legalCheckKey>', () => {
    const enterprise = truth.filter((t) => t.accountType === 'Enterprise');
    expect(enterprise).toHaveLength(7);
    for (const t of enterprise) {
      const without: GroundTruthCase = { ...t, steps: t.steps.filter((s) => s.activity !== 'legalCheck') };
      const [c] = groundTruthEventLog([without], ids);
      if (c === undefined) throw new Error('no case');
      expect(replay(c, version)).toEqual({ verdict: 'deviating', deviations: [{ kind: 'skipped', key: `skipped:${LEGAL}`, ref: LEGAL }], unknownActivities: [] });
    }
  });

  it('issue IDs do not matter: the same case under another ID replays the same', () => {
    const [first] = log;
    if (first === undefined) throw new Error('no case');
    expect(replay({ ...first, issueId: '99999' as IssueId }, version)).toEqual(replay(first, version));
  });
});
