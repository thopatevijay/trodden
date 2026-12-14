/**
 * The SOP mapping grammar (ADR-0022). A sentence maps to an existing step key, to an activity with an
 * optional condition on a decision-rule field, or to nothing. Values are plain: a number (no currency
 * is ever assumed, ADR-0018), a string or option ID, or a list of them for `in`. IDs only (ADR-0024).
 */
import type { StepKey } from '../draft';
import type { ActivityId, FieldId } from '../ids';

export const SOP_OPS = ['eq', 'neq', 'lt', 'lte', 'gt', 'gte', 'in'] as const;
export type SopOp = (typeof SOP_OPS)[number];

export interface SopCondition {
  readonly fieldId: FieldId;
  readonly op: SopOp;
  readonly value: number | string | readonly string[];
}

export type SopMapping =
  | { readonly kind: 'step'; readonly stepKey: StepKey }
  | { readonly kind: 'activity'; readonly activityId: ActivityId; readonly when?: SopCondition }
  | { readonly kind: 'none' };

export const NONE: SopMapping = Object.freeze({ kind: 'none' });

/** What a mapping may refer to: the draft or version's steps, activities and rule fields. */
export interface AllowedSets {
  readonly stepKeys: ReadonlySet<string>;
  /** Observed in the run ∪ statuses (or Stage options) of the work type. */
  readonly activityIds: ReadonlySet<string>;
  /** Fields the decision rules use. */
  readonly fieldIds: ReadonlySet<string>;
}
