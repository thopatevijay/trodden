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

/** Purity, then larger match leaf, then field ID, operator and value: a total order. */
function rank(a: Scored, b: Scored): number {
  const av = typeof a.cond.value === 'number' && typeof b.cond.value === 'number' ? a.cond.value - b.cond.value : 0;
  return (
    purity(b) - purity(a) ||
    b.matched - a.matched ||
    compareText(a.cond.fieldId, b.cond.fieldId) ||
    OP_ORDER.indexOf(a.cond.op) - OP_ORDER.indexOf(b.cond.op) ||
    av ||
    compareText(valueText(a.cond), valueText(b.cond))
  );
}

function numericCandidates(fieldId: FieldId, values: readonly number[], meta: FieldMeta | undefined): Condition[] {
  const distinct = [...new Set(values)].sort((a, b) => a - b);
  const currency = meta?.currency === undefined ? {} : { currency: meta.currency };
  return distinct.slice(1).flatMap((v, i) => {
    const t = ((distinct[i] as number) + v) / 2;
    return [
      { fieldId, op: 'gt', value: t, ...currency },
      { fieldId, op: 'lte', value: t, ...currency },
    ] as Condition[];
  });
}

function subsets(values: readonly string[], size: number, start = 0): string[][] {
  if (size === 0) return [[]];
  return values.slice(start).flatMap((v, i) => subsets(values, size - 1, start + i + 1).map((rest) => [v, ...rest]));
}

function categoricalCandidates(fieldId: FieldId, values: readonly string[], positiveValues: readonly string[]): Condition[] {
  const eq: Condition[] = [...new Set(values)].sort(compareText).map((value) => ({ fieldId, op: 'eq', value }));
  const source = [...new Set(positiveValues)].sort(compareText);
  if (source.length > MAX_IN_SOURCE_VALUES) return eq;
  const sets = [...subsets(source, 2), ...subsets(source, 3)];
  return [...eq, ...sets.map((value): Condition => ({ fieldId, op: 'in', value }))];
}

/** Every candidate condition over the attributes seen in `population`. */
function candidates(population: readonly Case[], positive: ReadonlySet<IssueId>, fields: FieldMetaMap): Condition[] {
  const byField = new Map<FieldId, { nums: number[]; strs: string[]; posStrs: string[] }>();
  for (const c of population) {
    for (const [f, v] of Object.entries(c.attributes) as [FieldId, unknown][]) {
      const slot = byField.get(f) ?? { nums: [], strs: [], posStrs: [] };
      if (typeof v === 'number' && Number.isFinite(v)) slot.nums.push(v);
      if (typeof v === 'string') {
        slot.strs.push(v);
        if (positive.has(c.issueId)) slot.posStrs.push(v);
      }
      byField.set(f, slot);
    }
  }
  return [...byField.entries()]
    .sort(([a], [b]) => compareText(a, b))
    .flatMap(([f, s]) => [...numericCandidates(f, s.nums, fields[f]), ...categoricalCandidates(f, s.strs, s.posStrs)]);
}

function score(cond: Condition, population: readonly Case[], positive: ReadonlySet<IssueId>): Scored {
  let matched = 0;
  let positives = 0;
  for (const c of population) {
    if (!evaluate(cond, c.attributes)) continue;
    matched++;
    if (positive.has(c.issueId)) positives++;
  }
  return { cond, matched, positives, rest: population.length - matched };
}

/** Candidates whose two leaves both have ≥ 5 cases, best first. */
function rankedSplits(population: readonly Case[], positive: ReadonlySet<IssueId>, fields: FieldMetaMap): Scored[] {
  return candidates(population, positive, fields)
    .map((cond) => score(cond, population, positive))
    .filter((s) => s.matched >= MIN_LEAF && s.rest >= MIN_LEAF)
    .sort(rank);
}

/** The best rule of depth ≤ 2 under ADR-0028, or `null` when the owner decides. */
export function findRule(population: readonly Case[], positive: ReadonlySet<IssueId>, fields: FieldMetaMap): Rule | null {
  const level1 = rankedSplits(population, positive, fields);
  const best = level1[0];
  if (best === undefined) return null;
  if (purity(best) >= MIN_PURITY) return best.cond;
  const inner = population.filter((c) => evaluate(best.cond, c.attributes));
  const level2 = rankedSplits(inner, positive, fields)[0];
  if (level2 === undefined || purity(level2) < MIN_PURITY) return null;
  return { all: [best.cond, level2.cond] };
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
