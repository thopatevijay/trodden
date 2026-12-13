import type { StepEdit } from './StepEditor';

/** The owner's review edits in client state, with the callbacks that change them (M2-08). */
export interface Review {
  readonly wording: Readonly<Record<string, string>>;
  readonly rejected: readonly string[];
  readonly onWording: (stepKey: string, wording: string | null) => void;
  readonly onToggle: (stepKey: string) => void;
}

/** The edit handle for one step, or null for a read-only viewer. */
export function stepEdit(review: Review | null, stepKey: string, number: number | null, label: string): StepEdit | null {
  if (review === null) return null;
  return { stepKey, number, label, rejected: review.rejected.includes(stepKey), onWording: review.onWording, onToggle: review.onToggle };
}
