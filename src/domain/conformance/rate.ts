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

export function conformanceRate(verdicts: Iterable<Verdict>): ConformanceRate {
  let conforming = 0;
  let deviating = 0;
  let workflowChanged = 0;
  for (const v of verdicts) {
    if (v === 'conforming') conforming++;
    else if (v === 'deviating') deviating++;
    else workflowChanged++;
  }
  const checked = conforming + deviating;
  return { conforming, checked, workflowChanged, rate: checked === 0 ? null : conforming / checked };
}
