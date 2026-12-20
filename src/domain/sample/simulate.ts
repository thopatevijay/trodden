/**
 * "Simulate new work" (ADR-0021, M3-05): a deterministic batch of new sample refunds, resolved after
 * v1 is approved, so drift shows on a judge's own site. Ten cases; six are Enterprise refunds that
 * skip the legal check (the ground truth's `legalCheck` activity, never a name), so its rule still
 * expects the step; four follow the procedure. Amounts come from the ground truth's bands, so the
 * Amount branch still applies. The same batch seed always gives the same batch.
 */
import type { CaseSpec } from './plan';
import { prng, stepsFor, type AccountType, type SampleActivity } from './refund-ground-truth';

export const SIMULATE_BATCH_SIZE = 10;
export const SIMULATE_SKIPS = 6;
/** The step the six skip: the ground truth's activity key (M3-04's alert counts `skipped:<its step key>`). */
export const SIMULATE_SKIPPED_ACTIVITY: SampleActivity = 'legalCheck';

/** The ground truth's amount bands (refund-ground-truth.ts): high > 500, mid 100–500, low < 100. */
function amountFor(rand: () => number): number {
  const band = rand();
  const intIn = (min: number, max: number): number => min + Math.floor(rand() * (max - min + 1));
  if (band < 0.2) return intIn(56, 240) * 10;
  if (band < 0.4) return intIn(11, 47) * 10;
  return intIn(15, 95);
}

/** Positions (0-based) of the skippers in a batch: a seeded shuffle, so they are not all first. */
function skipPositions(rand: () => number): Set<number> {
  const order = Array.from({ length: SIMULATE_BATCH_SIZE }, (_, i) => i);
  for (let i = order.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [order[i], order[j]] = [order[j] as number, order[i] as number];
  }
  return new Set(order.slice(0, SIMULATE_SKIPS));
}

/** The batch whose first seed index is `batchSeed`: cases `batchSeed … batchSeed + 9`. */
export function simulateBatch(batchSeed: number): CaseSpec[] {
  const rand = prng(batchSeed);
  const skips = skipPositions(rand);
  return Array.from({ length: SIMULATE_BATCH_SIZE }, (_, i) => {
    const skip = skips.has(i);
    const amount = amountFor(rand);
    const accountType: AccountType = skip ? 'Enterprise' : rand() < 0.55 ? 'Business' : 'Personal';
    const steps = stepsFor(amount, accountType, false).filter((s) => !(skip && s.activity === SIMULATE_SKIPPED_ACTIVITY));
    const index = batchSeed + i;
    return { index, kind: 'refund', summary: `Refund over policy limit (new sample, seed #${index + 1})`, amount, accountType, steps, resolved: true };
  });
}

/** The batch seed that holds a simulated seed index, given where simulated indexes start. */
export function batchSeedOf(index: number, firstIndex: number): number {
  return firstIndex + Math.floor((index - firstIndex) / SIMULATE_BATCH_SIZE) * SIMULATE_BATCH_SIZE;
}

/** The next batch's seed after `finished` complete batches. */
export function nextBatchSeed(finished: number, firstIndex: number): number {
  return firstIndex + finished * SIMULATE_BATCH_SIZE;
}
