/**
 * The seed plan (M2-04): seed index → case spec. Indexes 0–49 are the ground truth's resolved cases;
 * 50 and 51 are the two unresolved demo items. The seed consumer walks a spec's steps in order,
 * setting Team before each transition (BL-01 7653265181), and resumes from `stepsDone`.
 */
import { REFUND_EXPECTED, REFUND_SEED, refundGroundTruth, type AccountType, type GroundTruthCase, type SampleStep } from './refund-ground-truth';
import { batchSeedOf, simulateBatch } from './simulate';

export type CaseKind = 'refund' | 'other';

export interface CaseSpec {
  readonly index: number;
  /** `refund`: the sample work type "Refund over policy limit"; `other`: the project's default Task. */
  readonly kind: CaseKind;
  readonly summary: string;
  readonly amount: number | null;
  readonly accountType: AccountType | null;
  readonly steps: readonly SampleStep[];
  /** True when the last step resolves the case (the ground truth); false for the demo items. */
  readonly resolved: boolean;
}

export const RESOLVED_CASES = REFUND_EXPECTED.cases;
/** The storyboard's "after" item: a $720 Enterprise refund, unresolved. */
export const DEMO_REFUND_INDEX = RESOLVED_CASES;
/** A second work type with no procedure, for the 2:55 guard. */
export const DEMO_OTHER_INDEX = RESOLVED_CASES + 1;
export const SAMPLE_TOTAL = RESOLVED_CASES + 2;

export const SAMPLE_WORK_TYPE = 'Refund over policy limit';
export const SAMPLE_LABEL = 'trodden-sample';
export const SEED_PROPERTY = 'trodden.seed';
export const PROJECT_PROPERTY = 'trodden.sample';

function fromTruth(c: GroundTruthCase): CaseSpec {
  // A seed index, not an ordinal: issues are created concurrently, so seed #4 may hold TROD-5 (BL-01 7883510607).
  const tag = `(sample seed #${c.index + 1})`;
  const summary = c.rework ? `Partial refund after a 2nd complaint ${tag}` : `${SAMPLE_WORK_TYPE} ${tag}`;
  return { index: c.index, kind: 'refund', summary, amount: c.amount, accountType: c.accountType, steps: c.steps, resolved: true };
}

const DEMO_REFUND: CaseSpec = {
  index: DEMO_REFUND_INDEX,
  kind: 'refund',
  summary: `${SAMPLE_WORK_TYPE}: $720 Enterprise account`,
  amount: 720,
  accountType: 'Enterprise',
  steps: [
    { activity: 'received', team: 'Support' },
    { activity: 'check', team: 'Support' },
  ],
  resolved: false,
};

const DEMO_OTHER: CaseSpec = {
  index: DEMO_OTHER_INDEX,
  kind: 'other',
  summary: 'Vendor payment exception',
  amount: null,
  accountType: null,
  steps: [{ activity: 'received', team: 'Support' }],
  resolved: false,
};

/** Every case spec, in index order. */
export function samplePlan(seed: number = REFUND_SEED): CaseSpec[] {
  return [...refundGroundTruth(seed).map(fromTruth), DEMO_REFUND, DEMO_OTHER];
}

let cached: readonly CaseSpec[] | null = null;

/**
 * The spec for one seed index (default seed): the seeded sample below SAMPLE_TOTAL, a simulated case
 * (M3-05) at or above it, `null` for a negative or non-integer index.
 */
export function planCase(index: number): CaseSpec | null {
  if (!Number.isInteger(index) || index < 0) return null;
  if (index >= SAMPLE_TOTAL) return simulateBatch(batchSeedOf(index, SAMPLE_TOTAL)).find((c) => c.index === index) ?? null;
  cached ??= samplePlan();
  return cached[index] ?? null;
}

/** Transitions a case still needs: the steps after the creation step that are not done yet. */
export function remainingSteps(spec: CaseSpec, stepsDone: number): readonly SampleStep[] {
  return spec.steps.slice(Math.max(1, stepsDone + 1));
}

/** `stepsDone` counts transitions made (the creation step is 0). A case is complete when all are made. */
export function isComplete(spec: CaseSpec, stepsDone: number): boolean {
  return stepsDone >= spec.steps.length - 1;
}

/**
 * Reconciles a recorded `stepsDone` with the issue's current activity after a crash between a
 * transition and its record: consecutive steps never share an activity, so a match on the next
 * step means it was made.
 */
export function reconcileStepsDone(spec: CaseSpec, stepsDone: number, currentActivity: string | null): number {
  const next = spec.steps[stepsDone + 1];
  return next !== undefined && next.activity === currentActivity ? stepsDone + 1 : stepsDone;
}

/** The first position of an activity in a spec (adopt: rebuild progress from a status), else 0. */
export function stepsDoneFromActivity(spec: CaseSpec, activity: string | null): number {
  const at = spec.steps.findIndex((s) => s.activity === activity);
  return at < 0 ? 0 : at;
}

/** Project keys in the order `load` tries them: TROD, TROD2 … TROD9. */
export function sampleKeyCandidates(max = 9): string[] {
  return Array.from({ length: max }, (_, i) => (i === 0 ? 'TROD' : `TROD${i + 1}`));
}
