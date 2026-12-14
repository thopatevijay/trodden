/**
 * Deterministic counts for SOP mappings (M3-01, ADR-0008, ADR-0022): every number shown beside a
 * sentence comes from here, over the run's stored per-case facts, never from the model.
 * - `step`: the step's own support, k = n (cases with the step), n = N (cases in the run).
 * - `activity` (+ `when`): n = cases matching the condition (all cases without one); k = of those,
 *   cases that went through the activity. A missing or wrongly typed value never matches.
 */
import type { SopCondition, SopMapping } from './grammar';

/** One resolved case as counting sees it: IDs and plain values only (no text, no accounts). */
export interface CaseFacts {
  readonly issueId: string;
  /** Activity IDs the case went through. */
  readonly activities: readonly string[];
  /** Decision-rule field ID → option ID, value or number. */
  readonly attributes: Readonly<Record<string, string | number>>;
}

export interface StepSupport {
  readonly key: string;
  readonly activityId: string;
  readonly support: { readonly n: number; readonly N: number };
}

export interface Count {
  readonly k: number;
  readonly n: number;
}

export function holds(c: SopCondition, attributes: CaseFacts['attributes']): boolean {
  const v = attributes[c.fieldId];
  if (v === undefined) return false;
  switch (c.op) {
    case 'lt':
      return typeof v === 'number' && typeof c.value === 'number' && v < c.value;
    case 'lte':
      return typeof v === 'number' && typeof c.value === 'number' && v <= c.value;
    case 'gt':
      return typeof v === 'number' && typeof c.value === 'number' && v > c.value;
    case 'gte':
      return typeof v === 'number' && typeof c.value === 'number' && v >= c.value;
    case 'eq':
      return typeof c.value !== 'object' && v === c.value;
    case 'neq':
      return typeof c.value !== 'object' && typeof v === typeof c.value && v !== c.value;
    case 'in':
      return Array.isArray(c.value) && typeof v === 'string' && c.value.includes(v);
  }
}

/** The count for one mapping; null for `none`, or an unknown step. */
export function countMapping(m: SopMapping, steps: readonly StepSupport[], facts: readonly CaseFacts[]): Count | null {
  if (m.kind === 'none') return null;
  if (m.kind === 'step') {
    const s = steps.find((x) => x.key === m.stepKey);
    return s === undefined ? null : { k: s.support.n, n: s.support.N };
  }
  const matching = m.when === undefined ? facts : facts.filter((f) => holds(m.when as SopCondition, f.attributes));
  return { k: matching.filter((f) => f.activities.includes(m.activityId)).length, n: matching.length };
}
