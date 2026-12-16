import { describe, expect, it } from 'vitest';
import recorded from '../../../fixtures/runs/TRODJR-run-result.json';
import type { Draft } from '../draft';
import type { BranchRule } from '../rules/decision-rules';
import { diff } from './diff';
import { buildVersionSteps, parseEdits, type VersionSteps } from './version';

const DRAFT = (recorded as unknown as { draft: Draft }).draft;
const KEYS = DRAFT.steps.map((s) => s.key);

function v(raw: unknown = {}): VersionSteps {
  const e = parseEdits(raw, KEYS);
  if (!e.ok) throw new Error(e.error);
  const b = buildVersionSteps(DRAFT, e.edits);
  if (!b.ok) throw new Error(b.error);
  return b.steps;
}
const kinds = (a: VersionSteps, b: VersionSteps) => diff(a, b).map((r) => [r.kind, r.key]);

describe('diff(vA, vB) by step key', () => {
  it('identical versions: no rows', () => {
    expect(diff(v(), v())).toEqual([]);
  });

  it('added and removed', () => {
    const without = v({ rejected: ['status:3'] });
    expect(kinds(without, v())).toEqual([['added', 'status:3']]);
    expect(kinds(v(), without)).toEqual([['removed', 'status:3']]);
    const [row] = diff(v(), without);
    expect(row?.before).toMatchObject({ position: 4, support: { n: 30, N: 60 } });
    expect(row?.after).toBeNull();
  });

  it('reworded: the effective label changed (owner wording)', () => {
    const rows = diff(v(), v({ wording: { 'status:10002': 'Refund closed' } }));
    expect(rows.map((r) => [r.kind, r.key, r.before?.label, r.after?.label, r.after?.labelSource])).toEqual([['reworded', 'status:10002', null, 'Refund closed', 'owner']]);
  });

  it('rule changed: owner decides became a rule', () => {
    const a = v();
    const rule: BranchRule = { kind: 'rule', step: 'status:3' as never, activityId: 'status:3' as never, decisionPoints: [], rule: { fieldId: 'customfield_10071' as never, op: 'gt', value: 500 }, support: { n: 30, N: 30 }, counterExamples: { matchedSkipped: [], tookUnmatched: [] }, evidenceKeys: [] };
    const b: VersionSteps = { ...a, branches: [rule] };
    expect(kinds(a, b)).toEqual([['rule', 'status:3']]);
  });

  it('support changed and team changed', () => {
    const a = v();
    const b: VersionSteps = { ...a, steps: a.steps.map((s) => (s.key === 'status:10002' ? { ...s, support: { n: 59, N: 62 }, team: 'Finance' } : s)) };
    expect(kinds(a, b)).toEqual([
      ['support', 'status:10002'],
      ['team', 'status:10002'],
    ]);
  });

  it('a branch step shows its branch count, as the step list does, and changes with it (BL-01 7736934124)', () => {
    const a = v();
    // status:3 is owner-decides, taken 30 of 60; its step support is also 30 of 60 in the fixture.
    const stepOnly: VersionSteps = { ...a, steps: a.steps.map((s) => (s.key === 'status:3' ? { ...s, support: { n: 31, N: 62 } } : s)) };
    expect(kinds(a, stepOnly)).toEqual([]);
    const taken: VersionSteps = { ...a, branches: a.branches.map((b) => (b.kind === 'owner-decides' ? { ...b, taken: 9, of: 9 } : b)) };
    const [row] = diff(a, taken);
    expect(row).toMatchObject({ kind: 'support', key: 'status:3', before: { support: { n: 30, N: 60 } }, after: { support: { n: 9, N: 9 } } });
  });

  it('reordered: the relative order of common steps changed', () => {
    const a = v();
    const [s1, s2, s3, s4] = a.steps;
    if (s1 === undefined || s2 === undefined || s3 === undefined || s4 === undefined) throw new Error('fixture');
    const b: VersionSteps = { ...a, steps: [s1, s3, s2, s4] };
    expect(kinds(a, b)).toEqual([
      ['reordered', 'status:10002'],
      ['reordered', 'status:10033'],
    ]);
  });

  it('several kinds at once come grouped by kind, then by position', () => {
    const a = v({ rejected: ['status:3'] });
    const b = v({ wording: { 'status:10032': 'Logged' } });
    expect(kinds(a, b)).toEqual([
      ['added', 'status:3'],
      ['reworded', 'status:10032'],
    ]);
  });
});
