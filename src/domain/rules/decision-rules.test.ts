import { describe, expect, it } from 'vitest';
import type { AttributeValue, Case } from '../history';
import { mine } from '../mining';
import { makeCase } from '../mining/testkit';
import { explainBranches, type BranchRule, type FieldMetaMap, type OwnerDecides, type RuleBranch } from './decision-rules';

const AMOUNT = 'customfield_10100';
const REGION = 'customfield_10200';
const TIER = 'customfield_10300';
const ACCOUNT = 'customfield_10400';

const MAIN = ['1', '2', '4'];
/** Finance approval (status 3) inserted after Triage (status 2). */
const BRANCH = ['1', '2', '3', '4'];

type Attrs = Record<string, AttributeValue>;
/** Builds cases with consecutive IDs: `[count, tookBranch, attributes(i)]`. */
function log(groups: readonly [number, boolean, (i: number) => Attrs][]): Case[] {
  let id = 1000;
  return groups.flatMap(([count, took, attrs]) => Array.from({ length: count }, (_, i) => makeCase(id++, took ? BRANCH : MAIN, attrs(i))));
}

function branches(cases: readonly Case[], fields: FieldMetaMap = {}): BranchRule[] {
  const m = mine(cases);
  if (m.kind !== 'mined') throw new Error(m.kind);
  expect(m.branchCandidates.map((b) => b.step.activityId)).toEqual(['status:3']);
  return explainBranches(cases, m, fields);
}
const asRule = (b: BranchRule | undefined): RuleBranch => {
  if (b?.kind !== 'rule') throw new Error(`expected a rule, got ${JSON.stringify(b)}`);
  return b;
};
const asOwner = (b: BranchRule | undefined): OwnerDecides => {
  if (b?.kind !== 'owner-decides') throw new Error(`expected owner-decides, got ${JSON.stringify(b)}`);
  return b;
};

/** 9 of 50 have amount > 500 (550–950) and all take Finance approval; the other 41 (100–450) do not. */
export const amountLog = (): Case[] =>
  log([
    [9, true, (i) => ({ [AMOUNT]: 550 + i * 50 })],
    [41, false, (i) => ({ [AMOUNT]: 100 + (i % 8) * 50 })],
  ]);

describe('numeric rules', () => {
  it('9 of 9 cases with amount > 500 take Finance approval: { amount gt 500 }, support 9 of 9', () => {
    const [b] = branches(amountLog());
    const r = asRule(b);
    expect(r.rule).toEqual({ fieldId: AMOUNT, op: 'gt', value: 500 });
    expect(r.support).toEqual({ n: 9, N: 9 });
    expect(r.evidenceKeys).toHaveLength(9);
    expect(r.counterExamples).toEqual({ matchedSkipped: [], tookUnmatched: [] });
    expect(r).toMatchObject({ step: 'status:3', activityId: 'status:3', decisionPoints: ['status:2'] });
  });

  it('a split whose smaller leaf has 4 cases is rejected: owner-decides with n of N and evidence keys', () => {
    const cases = log([
      [4, true, () => ({ [AMOUNT]: 800 })],
      [46, false, (i) => ({ [AMOUNT]: 100 + (i % 8) * 50 })],
    ]);
    const o = asOwner(branches(cases)[0]);
    expect(o).toMatchObject({ taken: 4, of: 50 });
    expect(o.evidenceKeys).toEqual(['1000', '1001', '1002', '1003']);
  });

  it('purity 0.9 (1 counter-example in 10) is accepted, and the counter-example is listed', () => {
    const cases = log([
      [9, true, () => ({ [AMOUNT]: 800 })],
      [1, false, () => ({ [AMOUNT]: 800 })],
      [40, false, () => ({ [AMOUNT]: 200 })],
    ]);
    const r = asRule(branches(cases)[0]);
    expect(r.rule).toEqual({ fieldId: AMOUNT, op: 'gt', value: 500 });
    expect(r.support).toEqual({ n: 9, N: 10 });
    expect(r.counterExamples).toEqual({ matchedSkipped: ['1009'], tookUnmatched: [] });
  });

  it('purity 0.85 (3 counter-examples in 20) is rejected', () => {
    const cases = log([
      [17, true, () => ({ [AMOUNT]: 800 })],
      [3, false, () => ({ [AMOUNT]: 800 })],
      [30, false, () => ({ [AMOUNT]: 200 })],
    ]);
    expect(asOwner(branches(cases)[0])).toMatchObject({ taken: 17, of: 50 });
  });

  it('lists cases that took the step without matching', () => {
    const cases = log([
      [10, true, () => ({ [AMOUNT]: 800 })],
      [1, true, () => ({ [AMOUNT]: 200 })],
      [40, false, () => ({ [AMOUNT]: 200 })],
    ]);
    expect(asRule(branches(cases)[0]).counterExamples).toEqual({ matchedSkipped: [], tookUnmatched: ['1010'] });
  });
});

describe('currency', () => {
  it('appears only when the field metadata has one, and is never inferred', () => {
    expect(asRule(branches(amountLog())[0]).rule).not.toHaveProperty('currency');
    expect(asRule(branches(amountLog(), { [REGION]: { currency: 'USD' } })[0]).rule).not.toHaveProperty('currency');
    expect(asRule(branches(amountLog(), { [AMOUNT]: { currency: 'EUR' } })[0]).rule).toEqual({
      fieldId: AMOUNT,
      op: 'gt',
      value: 500,
      currency: 'EUR',
    });
  });
});

describe('categorical rules', () => {
  it('7 of 7 accountType = enterprise take Legal check: an eq rule with support 7 of 7', () => {
    const cases = log([
      [7, true, () => ({ [ACCOUNT]: 'enterprise' })],
      [20, false, () => ({ [ACCOUNT]: 'smb' })],
      [13, false, () => ({ [ACCOUNT]: 'mid' })],
    ]);
    const r = asRule(branches(cases)[0]);
    expect(r.rule).toEqual({ fieldId: ACCOUNT, op: 'eq', value: 'enterprise' });
    expect(r.support).toEqual({ n: 7, N: 7 });
  });

  it('uses in when no single value qualifies but a small set does', () => {
    const cases = log([
      [6, true, () => ({ [ACCOUNT]: 'enterprise' })],
      [4, true, () => ({ [ACCOUNT]: 'gov' })],
      [30, false, (i) => ({ [ACCOUNT]: i % 2 === 0 ? 'smb' : 'mid' })],
    ]);
    // eq enterprise is 6 of 6 but leaves 4 positives outside; eq gov has a 4-case leaf. Both are pure,
    // so the larger leaf wins: in [enterprise, gov], 10 of 10.
    expect(asRule(branches(cases)[0]).rule).toEqual({ fieldId: ACCOUNT, op: 'in', value: ['enterprise', 'gov'] });
  });
});

describe('depth 2', () => {
  const cell = (amount: number, region: string, tier?: string): Attrs => ({
    [AMOUNT]: amount,
    [REGION]: region,
    ...(tier === undefined ? {} : { [TIER]: tier }),
  });

  it('a branch explained only by two attributes together returns an all rule', () => {
    const cases = log([
      [15, true, () => cell(800, 'EU')],
      [15, false, () => cell(800, 'US')],
      [15, false, () => cell(300, 'EU')],
      [15, false, () => cell(300, 'US')],
    ]);
    const r = asRule(branches(cases)[0]);
    expect(r.rule).toEqual({ all: [{ fieldId: AMOUNT, op: 'gt', value: 550 }, { fieldId: REGION, op: 'eq', value: 'EU' }] });
    expect(r.support).toEqual({ n: 15, N: 15 });
  });

  it('a branch that would need depth 3 returns owner-decides', () => {
    const groups: [number, boolean, (i: number) => Attrs][] = [];
    for (const amount of [800, 300]) {
      for (const region of ['EU', 'US']) {
        for (const tier of ['gold', 'basic']) {
          groups.push([10, amount === 800 && region === 'EU' && tier === 'gold', () => cell(amount, region, tier)]);
        }
      }
    }
    expect(asOwner(branches(log(groups))[0])).toMatchObject({ taken: 10, of: 80 });
  });
});

describe('depth-2 search over every qualifying leaf', () => {
  it('finds the pair from a continuous attribute and centres the threshold in the gap', () => {
    // Value bands 1000–8000 and 12000–50000; Legal review only when value > 10000 and region = EU.
    const cases = log([
      [12, true, (i) => ({ [AMOUNT]: 12_500 + i * 3_000, [REGION]: 'EU' })],
      [12, false, (i) => ({ [AMOUNT]: 13_000 + i * 3_000, [REGION]: 'US' })],
      [12, false, (i) => ({ [AMOUNT]: 1_500 + i * 500, [REGION]: 'EU' })],
      [12, false, (i) => ({ [AMOUNT]: 1_000 + i * 500, [REGION]: 'US' })],
    ]);
    const r = asRule(branches(cases)[0]);
    // Among EU cases the gap is 7000 (largest low) to 12500 (smallest high): centred at 9750.
    expect(r.rule).toEqual({ all: [{ fieldId: AMOUNT, op: 'gt', value: 9750 }, { fieldId: REGION, op: 'eq', value: 'EU' }] });
    expect(r.support).toEqual({ n: 12, N: 12 });
  });
});

describe('coverage among splits that clear the purity bar', () => {
  it('prefers the split explaining most cases that took the step over a small lucky tail', () => {
    // amount > 500: 27 of 30 took Finance approval (0.9). amount > 2000: 6 of 6 (1.0) but explains only 6.
    const cases = log([
      [6, true, (i) => ({ [AMOUNT]: 2_100 + i * 100 })],
      [21, true, (i) => ({ [AMOUNT]: 550 + i * 50 })],
      [3, false, (i) => ({ [AMOUNT]: 700 + i * 50 })],
      [40, false, (i) => ({ [AMOUNT]: 100 + (i % 8) * 50 })],
    ]);
    const r = asRule(branches(cases)[0]);
    expect(r.rule).toEqual({ fieldId: AMOUNT, op: 'gt', value: 500 });
    expect(r.support).toEqual({ n: 27, N: 30 });
  });
});
