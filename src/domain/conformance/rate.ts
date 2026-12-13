/**
 * The conformance rate of a version (PROJECT.md §2): conforming ÷ checked, where `workflow_changed`
 * checks are not counted at all (they say the workflow moved, not how the team followed it).
 */
import type { Verdict } from './replay';

export interface ConformanceRate {
  readonly conforming: number;
  /** Conforming plus deviating. */
  readonly checked: number;
  /** Left out of the rate. */
  readonly workflowChanged: number;
  /** `conforming / checked`, or `null` before any check counts. */
  readonly rate: number | null;
}

export type VerdictCounts = Readonly<Partial<Record<Verdict, number>>>;

export function rateFromCounts(counts: VerdictCounts): ConformanceRate {
  const conforming = counts.conforming ?? 0;
  const checked = conforming + (counts.deviating ?? 0);
  return { conforming, checked, workflowChanged: counts.workflow_changed ?? 0, rate: checked === 0 ? null : conforming / checked };
}

export function conformanceRate(verdicts: Iterable<Verdict>): ConformanceRate {
  const counts: Partial<Record<Verdict, number>> = {};
  for (const v of verdicts) counts[v] = (counts[v] ?? 0) + 1;
  return rateFromCounts(counts);
}
