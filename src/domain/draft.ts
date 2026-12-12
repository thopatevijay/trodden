/**
 * The draft procedure a discovery run produces (docs/architecture.md §2, discovery module). Every
 * step and count comes from the event log; the LLM only writes `label.llm` (ADR-0008). A step's key
 * is derived from its activity ID, never from a label.
 */
import type { ActivityId, Brand, IssueId, ProcedureId, RunId } from './ids';
import type { BranchRule } from './rules/decision-rules';

export type StepKey = Brand<'StepKey'>;

/** The step key for an activity: the activity ID itself, under its own brand. */
export function stepKey(activityId: ActivityId): StepKey {
  return activityId as string as StepKey;
}

/** Label caps (ADR-0012): LLM wording is short and shown beside the deterministic label. */
export const LABEL_CAPS = { llm: 80, deterministic: 120 } as const;

export interface StepLabel {
  readonly deterministic: string | null;
  readonly llm: string | null;
}

export interface Support {
  /** Cases that contain this step. */
  readonly n: number;
  /** Cases in the run. */
  readonly N: number;
}

export interface Step {
  readonly key: StepKey;
  readonly activityId: ActivityId;
  readonly label: StepLabel;
  readonly team: string | null;
  readonly support: Support;
  /** The issues behind `support.n`: exactly `n` distinct IDs. */
  readonly evidenceKeys: readonly IssueId[];
}

export interface Edge {
  readonly from: StepKey;
  readonly to: StepKey;
  /** Cases that go directly from `from` to `to`. */
  readonly cases: number;
}

export interface Draft {
  readonly runId: RunId;
  readonly procedureId: ProcedureId;
  readonly N: number;
  readonly steps: readonly Step[];
  readonly edges: readonly Edge[];
  /** One condition or "owner decides" per branch step (M2-02, ADR-0028). */
  readonly branches: readonly BranchRule[];
  /** Exception paths: not produced yet. */
  readonly exceptions: readonly [];
}
