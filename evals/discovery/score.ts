/**
 * Scoring a discovered draft against its ground truth (ADR-0014). Steps match on activity ID. No
 * draft (not enough signal, no dominant path) scores 0, never a skip.
 */
import type { Draft } from '../../src/domain/draft';
import type { Case } from '../../src/domain/history';
import type { NoDominantPath, NotEnoughSignal } from '../../src/domain/mining/types';
import { isCompound, type Condition, type Rule } from '../../src/domain/rules/condition';
import { truthActivities, type GroundTruth, type TruthBranch } from './generator';

export interface Score {
  readonly precision: number;
  readonly recall: number;
  /**
   * Share of truth rules recovered; `null` when the truth has no rules. Same field and operator, the
   * same category values, and a numeric threshold that splits this log's cases exactly as the truth
   * threshold does (owner decision on #23, 2026-12-12).
   */
  readonly ruleRecovery: number | null;
  /** Reported only: a numeric threshold must also lie inside the truth's band gap. */
  readonly ruleRecoveryBandGap: number | null;
  readonly drafted: boolean;
}

const conditions = (rule: Rule): readonly Condition[] => (isCompound(rule) ? rule.all : [rule]);

function sameValues(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && [...a].sort().every((v, i) => v === [...b].sort()[i]);
}

/** Same field and operator; a numeric threshold inside the truth's gap; the same category values. */
function conditionMatches(found: Condition, want: Condition, gaps: TruthBranch['gaps']): boolean {
  if (found.fieldId !== want.fieldId || found.op !== want.op) return false;
  if (typeof want.value === 'number') {
    const gap = gaps?.[want.fieldId];
    return typeof found.value === 'number' && (gap === undefined ? found.value === want.value : found.value >= gap[0] && found.value <= gap[1]);
  }
  if (typeof want.value === 'string') return found.value === want.value;
  return Array.isArray(found.value) && sameValues(found.value, want.value);
}

/** A rule matches when its conditions match the truth's one-to-one, in any order. */
export function ruleMatches(found: Rule, truth: TruthBranch): boolean {
  const want = conditions(truth.rule);
  const got = conditions(found);
  if (want.length !== got.length) return false;
  return want.every((w) => got.some((g) => conditionMatches(g, w, truth.gaps))) && got.every((g) => want.some((w) => conditionMatches(g, w, truth.gaps)));
}

/** Per numeric truth condition: the log's nearest values on either side of the truth threshold. */
function partitionGaps(truth: TruthBranch, log: readonly Case[]): Record<string, readonly [number, number]> {
  const gaps: Record<string, readonly [number, number]> = {};
  for (const c of conditions(truth.rule)) {
    if (typeof c.value !== 'number') continue;
    const t = c.value;
    const values = log.map((x) => x.attributes[c.fieldId]).filter((v): v is number => typeof v === 'number');
    const lo = Math.max(...values.filter((v) => v <= t));
    const hi = Math.min(...values.filter((v) => v > t));
    gaps[c.fieldId] = [lo, hi - Number.EPSILON * Math.abs(hi)];
  }
  return gaps;
}

function recovered(truth: GroundTruth, result: Draft, gapsOf: (t: TruthBranch) => TruthBranch['gaps']): number {
  return truth.branches.filter((t) => {
    const gaps = gapsOf(t);
    const scored: TruthBranch = gaps === undefined ? t : { ...t, gaps };
    return result.branches.some((b) => b.activityId === t.activityId && b.kind === 'rule' && ruleMatches(b.rule, scored));
  }).length;
}

export function score(truth: GroundTruth, result: Draft | NotEnoughSignal | NoDominantPath, log: readonly Case[] = []): Score {
  const hasRules = truth.branches.length > 0;
  if (!('steps' in result)) {
    return { precision: 0, recall: 0, ruleRecovery: hasRules ? 0 : null, ruleRecoveryBandGap: hasRules ? 0 : null, drafted: false };
  }
  const want = new Set(truthActivities(truth));
  const got = new Set<string>(result.steps.map((s) => s.activityId));
  const hit = [...got].filter((a) => want.has(a)).length;
  const n = truth.branches.length;
  return {
    precision: got.size === 0 ? 0 : hit / got.size,
    recall: hit / want.size,
    ruleRecovery: hasRules ? recovered(truth, result, (t) => partitionGaps(t, log)) / n : null,
    ruleRecoveryBandGap: hasRules ? recovered(truth, result, (t) => t.gaps) / n : null,
    drafted: true,
  };
}
