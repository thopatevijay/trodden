import { describe, expect, it } from 'vitest';
import type { AttributeValue, Case } from '../history';
import type { ProcedureId, RunId } from '../ids';
import { validateDraft } from '../invariants';
import { mine } from '../mining';
import { makeCase, repeat, shuffled } from '../mining/testkit';
import { toPlain } from '../rules/condition';
import { buildDraft } from './draft';

const AMOUNT = 'customfield_10100';
const ACCOUNT = 'customfield_10400';
const ids = { runId: 'run-1' as RunId, procedureId: 'proc-1' as ProcedureId };

/** Refund process: Finance approval (3) when amount > 500; Legal check (5) for enterprise accounts. */
function refundLog(): Case[] {
  const cases: Case[] = [];
  for (let i = 0; i < 60; i++) {
    const amount = i < 10 ? 550 + i * 40 : 100 + (i % 8) * 50;
    const account = i % 6 === 0 ? 'enterprise' : i % 2 === 0 ? 'smb' : 'mid';
    const steps = ['1', '2', ...(amount > 500 ? ['3'] : []), ...(account === 'enterprise' ? ['5'] : []), '4'];
    const attrs: Record<string, AttributeValue> = { [AMOUNT]: amount, [ACCOUNT]: account };
    cases.push(makeCase(5000 + i, steps, attrs));
  }
  return cases;
}

describe('buildDraft', () => {
  it('assembles spine and branch steps, edges between them, and one rule per branch', () => {
    const d = buildDraft(refundLog(), ids);
    if (!('steps' in d)) throw new Error(d.kind);
    expect(d.N).toBe(60);
    expect(d.steps.map((s) => s.key)).toEqual(['status:1', 'status:2', 'status:4', 'status:3', 'status:5']);
    expect(d.steps.every((s) => s.label.deterministic === null && s.label.llm === null)).toBe(true);
    expect(d.branches.map((b) => [b.step, b.kind])).toEqual([
      ['status:3', 'rule'],
      ['status:5', 'rule'],
    ]);
    const plain = d.branches.map((b) => (b.kind === 'rule' ? toPlain(b.rule, { [AMOUNT]: 'Refund amount', [ACCOUNT]: 'Account type' }) : ''));
    expect(plain).toEqual(['Refund amount > 500', 'Account type = enterprise']);
    expect(d.edges.every((e) => e.from !== 'start' && e.to !== 'end')).toBe(true);
    expect(d.exceptions).toEqual([]);
    expect(validateDraft(d)).toEqual([]);
  });

  it('on fewer than 30 cases returns not-enough-signal unchanged from M2-01', () => {
    const small = repeat(1, 29, ['1', '2', '3', '4']);
    const d = buildDraft(small, ids);
    expect(d).toEqual({ kind: 'not-enough-signal', cases: 29, activities: 4, needCases: 30, needActivities: 3 });
    expect(d).toEqual(mine(small));
  });

  it('passes no-dominant-path through unchanged', () => {
    const log = Array.from({ length: 40 }, (_, i) => makeCase(i + 1, ['1', String(100 + i), '2']));
    expect(buildDraft(log, ids)).toEqual(mine(log));
  });

  it('copies the currency from field metadata into the rule', () => {
    const d = buildDraft(refundLog(), { ...ids, fields: { [AMOUNT]: { currency: 'EUR' } } });
    if (!('steps' in d)) throw new Error(d.kind);
    const [finance] = d.branches;
    expect(finance?.kind === 'rule' && finance.rule).toEqual({ fieldId: AMOUNT, op: 'gt', value: 500, currency: 'EUR' });
  });

  it('attributes are keyed by field ID: renaming the field gives a deep-equal rule', () => {
    // Field names exist only at read time (toPlain); the draft never sees them.
    const before = { [AMOUNT]: 'Refund amount', [ACCOUNT]: 'Account type' };
    const after = { [AMOUNT]: 'Montant du remboursement', [ACCOUNT]: 'Type de compte' };
    const d1 = buildDraft(refundLog(), ids);
    const d2 = buildDraft(refundLog(), ids);
    if (!('steps' in d1) || !('steps' in d2)) throw new Error('unexpected');
    expect(d2).toEqual(d1);
    expect(JSON.stringify(d1)).not.toContain('Refund amount');
    const [r] = d2.branches;
    if (r?.kind !== 'rule') throw new Error('unexpected');
    expect(toPlain(r.rule, before)).toBe('Refund amount > 500');
    expect(toPlain(r.rule, after)).toBe('Montant du remboursement > 500');
  });

  it('shuffled input gives a deep-equal output (20 shuffles)', () => {
    const log = refundLog();
    const expected = buildDraft(log, ids);
    for (let seed = 1; seed <= 20; seed++) {
      const scrambled = shuffled(log, seed).map((c, i) => ({ ...c, events: shuffled(c.events, seed * 31 + i) }));
      expect(buildDraft(scrambled, ids)).toEqual(expected);
    }
  });
});
