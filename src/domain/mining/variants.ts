/**
 * Variants: the distinct first-pass traces, each with its cases. Outliers are variants with fewer
 * than max(2, 5% of N) cases; they are reported with their issue IDs and stay in N.
 */
import type { ActivityId, IssueId } from '../ids';
import { CaseGroups, compareTraces, sortIssueIds } from './evidence';
import type { CollapsedCase, Variant } from './types';

const SEP = ' ';
export const OUTLIER_SHARE = 0.05;

export function outlierThreshold(N: number): number {
  return Math.max(2, OUTLIER_SHARE * N);
}

/** Sorted by case count descending, then by trace. */
export function buildVariants(cases: readonly CollapsedCase[]): Variant[] {
  const groups = new CaseGroups<string>();
  for (const c of cases) groups.add(c.trace.join(SEP), c.issueId);
  const threshold = outlierThreshold(cases.length);
  return groups
    .entries()
    .map(({ key, evidenceKeys }) => ({
      trace: key === '' ? [] : key.split(SEP).map((a) => a as ActivityId),
      cases: evidenceKeys.length,
      evidenceKeys,
      outlier: evidenceKeys.length < threshold,
    }))
    .sort((a, b) => b.cases - a.cases || compareTraces(a.trace, b.trace));
}

export function outlierCases(variants: readonly Variant[]): IssueId[] {
  return sortIssueIds(variants.filter((v) => v.outlier).flatMap((v) => v.evidenceKeys));
}
