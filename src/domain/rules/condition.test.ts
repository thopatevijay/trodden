import { describe, expect, it } from 'vitest';
import type { FieldId } from '../ids';
import { evaluate, toPlain, type Condition, type Rule } from './condition';

const AMOUNT = 'customfield_10100' as FieldId;
const REGION = 'customfield_10200' as FieldId;

describe('evaluate', () => {
  it.each([
    [{ fieldId: AMOUNT, op: 'gt', value: 500 }, 501, true],
    [{ fieldId: AMOUNT, op: 'gt', value: 500 }, 500, false],
    [{ fieldId: AMOUNT, op: 'gte', value: 500 }, 500, true],
    [{ fieldId: AMOUNT, op: 'lt', value: 500 }, 499, true],
    [{ fieldId: AMOUNT, op: 'lte', value: 500 }, 500, true],
    [{ fieldId: AMOUNT, op: 'lte', value: 500 }, 501, false],
  ] as [Condition, number, boolean][])('%j on %s → %s', (cond, amount, expected) => {
    expect(evaluate(cond, { [AMOUNT]: amount })).toBe(expected);
  });

  it('matches eq and in on strings', () => {
    expect(evaluate({ fieldId: REGION, op: 'eq', value: 'EU' }, { [REGION]: 'EU' })).toBe(true);
    expect(evaluate({ fieldId: REGION, op: 'in', value: ['EU', 'UK'] }, { [REGION]: 'UK' })).toBe(true);
    expect(evaluate({ fieldId: REGION, op: 'in', value: ['EU', 'UK'] }, { [REGION]: 'US' })).toBe(false);
  });

  it('a missing, null or wrongly typed value never matches, whichever side of a threshold', () => {
    for (const attrs of [{}, { [AMOUNT]: null }, { [AMOUNT]: '800' }]) {
      expect(evaluate({ fieldId: AMOUNT, op: 'gt', value: 500 }, attrs)).toBe(false);
      expect(evaluate({ fieldId: AMOUNT, op: 'lte', value: 500 }, attrs)).toBe(false);
    }
    expect(evaluate({ fieldId: REGION, op: 'eq', value: '1' }, { [REGION]: 1 })).toBe(false);
  });

  it('an all rule needs both conditions', () => {
    const rule: Rule = { all: [{ fieldId: AMOUNT, op: 'gt', value: 500 }, { fieldId: REGION, op: 'eq', value: 'EU' }] };
    expect(evaluate(rule, { [AMOUNT]: 800, [REGION]: 'EU' })).toBe(true);
    expect(evaluate(rule, { [AMOUNT]: 800, [REGION]: 'US' })).toBe(false);
  });
});

describe('toPlain', () => {
  const names = { [AMOUNT]: 'Refund amount', [REGION]: 'Region' };

  it('names fields at read time and shows a currency only when the condition has one', () => {
    expect(toPlain({ fieldId: AMOUNT, op: 'gt', value: 500 }, names)).toBe('Refund amount > 500');
    expect(toPlain({ fieldId: AMOUNT, op: 'lte', value: 500, currency: 'EUR' }, names)).toBe('Refund amount ≤ 500 EUR');
    expect(toPlain({ fieldId: REGION, op: 'in', value: ['EU', 'UK'] }, names)).toBe('Region is one of EU, UK');
  });

  it('joins depth-2 rules with "and", and falls back to the field ID', () => {
    const rule: Rule = { all: [{ fieldId: AMOUNT, op: 'gt', value: 500 }, { fieldId: REGION, op: 'eq', value: 'EU' }] };
    expect(toPlain(rule, names)).toBe('Refund amount > 500 and Region = EU');
    expect(toPlain(rule, {})).toBe('customfield_10100 > 500 and customfield_10200 = EU');
  });

  it('names categorical option IDs when given (ADR-0031), else shows the ID', () => {
    const options = { [REGION]: { '10701': 'Europe', '10702': 'United Kingdom' } };
    expect(toPlain({ fieldId: REGION, op: 'eq', value: '10701' }, names, options)).toBe('Region = Europe');
    expect(toPlain({ fieldId: REGION, op: 'in', value: ['10701', '10799'] }, names, options)).toBe('Region is one of Europe, 10799');
    expect(toPlain({ fieldId: AMOUNT, op: 'gt', value: 10701 }, names, { [AMOUNT]: { '10701': 'x' } })).toBe('Refund amount > 10701');
  });
});
