/**
 * "Not enough signal" (ADR-0014): below 30 cases or 3 distinct activities after collapse, there is
 * no draft at all, never a partial one.
 */
import type { ActivityId } from '../ids';
import { MIN_ACTIVITIES, MIN_CASES, type CollapsedCase, type NotEnoughSignal } from './types';

export function distinctActivities(cases: readonly CollapsedCase[]): number {
  const all = new Set<ActivityId>();
  for (const c of cases) for (const a of c.trace) all.add(a);
  return all.size;
}

/** The refusal when the log is too thin, else `null`. */
export function checkSignal(cases: readonly CollapsedCase[]): NotEnoughSignal | null {
  const activities = distinctActivities(cases);
  if (cases.length >= MIN_CASES && activities >= MIN_ACTIVITIES) return null;
  return { kind: 'not-enough-signal', cases: cases.length, activities, needCases: MIN_CASES, needActivities: MIN_ACTIVITIES };
}
