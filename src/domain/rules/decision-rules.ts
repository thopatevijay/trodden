/**
 * Branch conditions (ADR-0007, ADR-0028): single-attribute rules, ≥ 5 cases per leaf, depth ≤ 2,
 * otherwise "owner decides". Every count comes from the event log; nothing is a classifier.
 */
import type { StepKey } from '../draft';
import type { Case } from '../history';
import { compareIds, type ActivityId, type FieldId, type IssueId } from '../ids';
import { compareText, sortIssueIds } from '../mining/evidence';
import { collapseCase } from '../mining/rework';
import { START, type BranchCandidate, type Mined, type NodeId } from '../mining/types';
import { evaluate, type Condition, type Rule } from './condition';

export const MIN_LEAF = 5;
export const MIN_PURITY = 0.9;
/** `in` sets: 2–3 values, from at most this many values seen among positives (ADR-0028). */
export const MAX_IN_SOURCE_VALUES = 8;

export interface FieldMeta {
  readonly currency?: string;
}
/** Field metadata by field ID: the only source of a currency. */
export type FieldMetaMap = Readonly<Record<string, FieldMeta>>;

interface BranchBase {
  readonly step: StepKey;
  readonly activityId: ActivityId;
  /** Sources of the kept in-edges: where the cases chose. */
  readonly decisionPoints: readonly NodeId[];
}

export interface RuleBranch extends BranchBase {
  readonly kind: 'rule';
  readonly rule: Rule;
  /** Counted inside the condition: `n` matched and took the step, of `N` matched. */
  readonly support: { readonly n: number; readonly N: number };
  readonly counterExamples: {
    /** Matched the condition but skipped the step. */
    readonly matchedSkipped: readonly IssueId[];
    /** Took the step without matching the condition. */
    readonly tookUnmatched: readonly IssueId[];
  };
  /** The `n` cases that matched and took the step. */
  readonly evidenceKeys: readonly IssueId[];
}

export interface OwnerDecides extends BranchBase {
  readonly kind: 'owner-decides';
  /** Cases that took the step. */
  readonly taken: number;
  /** Cases that reached the decision point. */
  readonly of: number;
  readonly evidenceKeys: readonly IssueId[];
}

export type BranchRule = RuleBranch | OwnerDecides;

/** One candidate condition scored on a population. */
interface Scored {
  readonly cond: Condition;
  readonly matched: number;
  readonly positives: number;
  readonly rest: number;
}

const OP_ORDER = ['gt', 'gte', 'lt', 'lte', 'eq', 'in'] as const;
const purity = (s: Scored): number => (s.matched === 0 ? 0 : s.positives / s.matched);
const valueText = (c: Condition): string => (Array.isArray(c.value) ? c.value.join('\u0000') : String(c.value));

/**
 * Splits that clear the purity bar first; among them the one explaining the most cases that took the
 * step, then purity, then larger match leaf, field ID, operator and value: a total order.
 */
function rank(a: Scored, b: Scored): number {
  const av = typeof a.cond.value === 'number' && typeof b.cond.value === 'number' ? a.cond.value - b.cond.value : 0;
  const clears = (s: Scored): number => (purity(s) >= MIN_PURITY ? 1 : 0);
  return (
    clears(b) - clears(a) ||
    (clears(a) === 1 ? b.positives - a.positives : 0) ||
    purity(b) - purity(a) ||
    b.matched - a.matched ||
    compareText(a.cond.fieldId, b.cond.fieldId) ||
    OP_ORDER.indexOf(a.cond.op) - OP_ORDER.indexOf(b.cond.op) ||
    av ||
    compareText(valueText(a.cond), valueText(b.cond))
  );
}

/** Numeric splits at each midpoint, scored in one sorted sweep (`gt t` and `lte t`). */
function numericSplits(fieldId: FieldId, points: readonly { v: number; p: boolean }[], size: number, meta: FieldMeta | undefined): Scored[] {
  const sorted = [...points].sort((a, b) => a.v - b.v);
  const totalP = sorted.filter((x) => x.p).length;
  const currency = meta?.currency === undefined ? {} : { currency: meta.currency };
  const out: Scored[] = [];
  let n = 0;
  let pos = 0;
  for (let i = 0; i < sorted.length; i++) {
    const x = sorted[i] as { v: number; p: boolean };
    n++;
    if (x.p) pos++;
    const next = sorted[i + 1];
    if (next === undefined || next.v === x.v) continue;
    const t = (x.v + next.v) / 2;
    out.push(
      { cond: { fieldId, op: 'gt', value: t, ...currency }, matched: sorted.length - n, positives: totalP - pos, rest: size - (sorted.length - n) },
      { cond: { fieldId, op: 'lte', value: t, ...currency }, matched: n, positives: pos, rest: size - n },
    );
  }
  return out;
}

function subsets(values: readonly string[], size: number, start = 0): string[][] {
  if (size === 0) return [[]];
  return values.slice(start).flatMap((v, i) => subsets(values, size - 1, start + i + 1).map((rest) => [v, ...rest]));
}

/** `eq` per value, then `in` of 2–3 values seen among positives, scored from value counts. */
function categoricalSplits(fieldId: FieldId, counts: ReadonlyMap<string, { n: number; p: number }>, size: number): Scored[] {
  const scored = (cond: Condition, values: readonly string[]): Scored => {
    let matched = 0;
    let positives = 0;
    for (const v of values) {
      matched += counts.get(v)?.n ?? 0;
      positives += counts.get(v)?.p ?? 0;
    }
    return { cond, matched, positives, rest: size - matched };
  };
  const values = [...counts.keys()].sort(compareText);
  const eq = values.map((value) => scored({ fieldId, op: 'eq', value }, [value]));
  const source = values.filter((v) => (counts.get(v)?.p ?? 0) > 0);
  if (source.length > MAX_IN_SOURCE_VALUES) return eq;
  return [...eq, ...[...subsets(source, 2), ...subsets(source, 3)].map((value) => scored({ fieldId, op: 'in', value }, value))];
}

/** Every candidate split over the attributes seen in `population`, scored. */
function allSplits(population: readonly Case[], positive: ReadonlySet<IssueId>, fields: FieldMetaMap): Scored[] {
  const byField = new Map<FieldId, { nums: { v: number; p: boolean }[]; cats: Map<string, { n: number; p: number }> }>();
  for (const c of population) {
    const p = positive.has(c.issueId);
    for (const [f, v] of Object.entries(c.attributes) as [FieldId, unknown][]) {
      const slot = byField.get(f) ?? { nums: [], cats: new Map<string, { n: number; p: number }>() };
      if (typeof v === 'number' && Number.isFinite(v)) slot.nums.push({ v, p });
      if (typeof v === 'string') {
        const cnt = slot.cats.get(v) ?? { n: 0, p: 0 };
        slot.cats.set(v, { n: cnt.n + 1, p: cnt.p + (p ? 1 : 0) });
      }
      byField.set(f, slot);
    }
  }
  return [...byField.entries()]
    .sort(([a], [b]) => compareText(a, b))
    .flatMap(([f, s]) => [...numericSplits(f, s.nums, population.length, fields[f]), ...categoricalSplits(f, s.cats, population.length)]);
}

/** Candidates whose two leaves both have ≥ 5 cases, best first. */
function rankedSplits(population: readonly Case[], positive: ReadonlySet<IssueId>, fields: FieldMetaMap): Scored[] {
  return allSplits(population, positive, fields)
    .filter((s) => s.matched >= MIN_LEAF && s.rest >= MIN_LEAF)
    .sort(rank);
}

/**
 * The best rule of depth ≤ 2 under ADR-0028, or `null` when the owner decides. Depth 2 tries the
 * nested split inside every qualifying depth-1 leaf; the best pair wins by the same ranking, then the
 * earlier depth-1 split.
 */
export function findRule(population: readonly Case[], positive: ReadonlySet<IssueId>, fields: FieldMetaMap): Rule | null {
  const level1 = rankedSplits(population, positive, fields);
  const best = level1[0];
  if (best === undefined) return null;
  if (purity(best) >= MIN_PURITY) return best.cond;
  let pair: { first: Condition; second: Scored } | null = null;
  for (const first of level1) {
    const inner = population.filter((c) => evaluate(first.cond, c.attributes));
    if (inner.length < 2 * MIN_LEAF) continue;
    const second = rankedSplits(inner, positive, fields)[0];
    if (second === undefined || purity(second) < MIN_PURITY) continue;
    const better = pair === null || rank(second, pair.second) < 0;
    if (better) pair = { first: first.cond, second };
  }
  if (pair === null) return null;
  const first = centred(pair.first, pair.second.cond, population);
  const second = centred(pair.second.cond, first, population);
  // Both conditions must hold, so their order carries no meaning: fix it by field ID, then operator.
  const [a, b] = [first, second].sort((x, y) => compareText(x.fieldId, y.fieldId) || OP_ORDER.indexOf(x.op) - OP_ORDER.indexOf(y.op));
  return { all: [a as Condition, b as Condition] };
}

/**
 * A numeric threshold moved to the middle of the empty gap around it, among the cases where `other`
 * holds. The cases matched do not change; only an arbitrary choice between equivalent thresholds does.
 */
function centred(cond: Condition, other: Condition, population: readonly Case[]): Condition {
  if (cond.op !== 'gt' && cond.op !== 'lte') return cond;
  let below = Number.NEGATIVE_INFINITY;
  let above = Number.POSITIVE_INFINITY;
  for (const c of population) {
    const v = c.attributes[cond.fieldId];
    if (typeof v !== 'number' || !Number.isFinite(v) || !evaluate(other, c.attributes)) continue;
    if (v <= cond.value) below = Math.max(below, v);
    else above = Math.min(above, v);
  }
  return Number.isFinite(below) && Number.isFinite(above) ? { ...cond, value: (below + above) / 2 } : cond;
}

function ruleBranch(base: BranchBase, rule: Rule, population: readonly Case[], positive: ReadonlySet<IssueId>): RuleBranch {
  const took: IssueId[] = [];
  const matchedSkipped: IssueId[] = [];
  const tookUnmatched: IssueId[] = [];
  for (const c of population) {
    const matches = evaluate(rule, c.attributes);
    const p = positive.has(c.issueId);
    if (matches && p) took.push(c.issueId);
    else if (matches) matchedSkipped.push(c.issueId);
    else if (p) tookUnmatched.push(c.issueId);
  }
  return {
    ...base,
    kind: 'rule',
    rule,
    support: { n: took.length, N: took.length + matchedSkipped.length },
    counterExamples: { matchedSkipped: sortIssueIds(matchedSkipped), tookUnmatched: sortIssueIds(tookUnmatched) },
    evidenceKeys: sortIssueIds(took),
  };
}

function explainOne(candidate: BranchCandidate, cases: readonly Case[], traces: ReadonlyMap<IssueId, ReadonlySet<NodeId>>, fields: FieldMetaMap): BranchRule {
  const decisionPoints = [...new Set(candidate.inEdges.map((e) => e.from))].sort(compareText);
  const positive = new Set(candidate.step.evidenceKeys);
  const reached = (c: Case): boolean => positive.has(c.issueId) || decisionPoints.some((d) => d === START || (traces.get(c.issueId)?.has(d) ?? false));
  const population = cases.filter(reached);
  const base: BranchBase = { step: candidate.step.key, activityId: candidate.step.activityId, decisionPoints };
  const rule = findRule(population, positive, fields);
  if (rule !== null) return ruleBranch(base, rule, population, positive);
  return { ...base, kind: 'owner-decides', taken: positive.size, of: population.length, evidenceKeys: sortIssueIds(positive) };
}

/** One rule or "owner decides" per branch candidate, in the candidates' order. */
export function explainBranches(log: readonly Case[], mining: Mined, fields: FieldMetaMap = {}): BranchRule[] {
  const cases = [...log].sort((a, b) => compareIds(a.issueId, b.issueId));
  const traces = new Map(cases.map((c) => [c.issueId, new Set<NodeId>(collapseCase(c, mining.flipWindowMs).trace)]));
  return mining.branchCandidates.map((b) => explainOne(b, cases, traces, fields));
}
