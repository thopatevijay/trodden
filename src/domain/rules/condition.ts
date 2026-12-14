/**
 * The condition grammar (ADR-0022): field ID, operator, value. Branch rules (M2-02) and SOP mapping
 * (M3-01) share it. Thresholds are plain numbers with an optional currency (ADR-0018). Attributes
 * are keyed by field ID (ADR-0024); field names are passed in only when a rule is displayed.
 */
import type { AttributeValue } from '../history';
import type { FieldId } from '../ids';

export type NumericOp = 'gt' | 'gte' | 'lt' | 'lte';

export interface NumericCondition {
  readonly fieldId: FieldId;
  readonly op: NumericOp;
  readonly value: number;
  /** Copied from the field's metadata; never inferred. */
  readonly currency?: string;
}

export type CategoricalCondition =
  | { readonly fieldId: FieldId; readonly op: 'eq'; readonly value: string }
  | { readonly fieldId: FieldId; readonly op: 'in'; readonly value: readonly string[] };

export type Condition = NumericCondition | CategoricalCondition;

/** Depth ≤ 2: one condition, or two that must both hold. */
export type Rule = Condition | { readonly all: readonly [Condition, Condition] };

export type Attributes = Readonly<Record<string, AttributeValue | undefined>>;

export function isCompound(rule: Rule): rule is { readonly all: readonly [Condition, Condition] } {
  return 'all' in rule;
}

function holds(c: Condition, attributes: Attributes): boolean {
  const v = attributes[c.fieldId];
  switch (c.op) {
    case 'gt':
      return typeof v === 'number' && v > c.value;
    case 'gte':
      return typeof v === 'number' && v >= c.value;
    case 'lt':
      return typeof v === 'number' && v < c.value;
    case 'lte':
      return typeof v === 'number' && v <= c.value;
    case 'eq':
      return typeof v === 'string' && v === c.value;
    case 'in':
      return typeof v === 'string' && c.value.includes(v);
  }
}

/** Whether a case's attributes satisfy the rule. A missing or wrongly typed value never matches. */
export function evaluate(rule: Rule, attributes: Attributes): boolean {
  return isCompound(rule) ? rule.all.every((c) => holds(c, attributes)) : holds(rule, attributes);
}

const SYMBOL: Readonly<Record<NumericOp, string>> = { gt: '>', gte: '≥', lt: '<', lte: '≤' };

/** Field ID → option ID → option name, resolved at read time (ADR-0031); unknown options show their ID. */
export type OptionNames = Readonly<Record<string, Readonly<Record<string, string>>>>;

function plainCondition(c: Condition, fieldNames: Readonly<Record<string, string>>, optionNames: OptionNames): string {
  const name = fieldNames[c.fieldId] ?? c.fieldId;
  const opt = (v: string): string => optionNames[c.fieldId]?.[v] ?? v;
  switch (c.op) {
    case 'eq':
      return `${name} = ${opt(c.value)}`;
    case 'in':
      return `${name} is one of ${c.value.map(opt).join(', ')}`;
    default:
      return `${name} ${SYMBOL[c.op]} ${c.value}${c.currency === undefined ? '' : ` ${c.currency}`}`;
  }
}

/** For display: `Amount > 500 EUR and Region = EU`. Unknown field IDs and option IDs are shown as the ID. */
export function toPlain(rule: Rule, fieldNames: Readonly<Record<string, string>>, optionNames: OptionNames = {}): string {
  return isCompound(rule) ? rule.all.map((c) => plainCondition(c, fieldNames, optionNames)).join(' and ') : plainCondition(rule, fieldNames, optionNames);
}
