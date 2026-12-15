/**
 * Owner-accepted comment activities carried into an approved version (ADR-0032). Pure. They ride
 * beside the counted steps, never among them: no activity ID, no "n of N", no effect on any step's
 * order or counts (ADR-0008, ADR-0022). Their only number is the distinct cases the quote came from.
 */
import type { StepKey } from '../draft';
import { labelProblem } from '../labelling/schema';
import { QUOTE_MAX, SUGGESTION_LABEL_MAX, supportOf, type StoredSuggestion, type SuggestionSource } from '../suggestions/validate';

/** One `steps_json.accepted` item: the same data the accepted decision stores, plus the anchor and label. */
export interface AcceptedActivity {
  /** The LLM wording the owner accepted (untrusted, one line, ≤ 80 characters). */
  readonly label: string;
  readonly afterStepKey: StepKey;
  /** The ≤ 280-character quote stored at acceptance (ADR-0026). */
  readonly quote: string;
  /** IDs and offsets only, never comment text. */
  readonly sources: readonly SuggestionSource[];
  /** Distinct cases among the sources: "accepted from comments, N cases". */
  readonly cases: number;
}

/** The latest decision on one suggestion item (`suggestion_decision`, latest row wins). */
export interface ItemDecision {
  readonly action: 'accept' | 'reject' | 'undo';
  readonly quote: string | null;
  readonly sources: readonly SuggestionSource[] | null;
}

const quoteOk = (q: string | null): q is string => q !== null && q.length > 0 && q.length <= QUOTE_MAX;

/**
 * The activities a version carries, in item order: latest decision `accept`, a stored quote of 1–280
 * characters, a valid label, and an anchor step that is in this version. Anything else is not carried.
 */
export function acceptedActivities(stored: readonly StoredSuggestion[], decisions: ReadonlyMap<number, ItemDecision>, keptKeys: ReadonlySet<string>): AcceptedActivity[] {
  return stored.flatMap((s, idx): AcceptedActivity[] => {
    const d = decisions.get(idx);
    if (d?.action !== 'accept' || !quoteOk(d.quote) || !keptKeys.has(s.afterStepKey)) return [];
    if (labelProblem(s.label, SUGGESTION_LABEL_MAX) !== null) return [];
    const sources = (d.sources ?? s.sources).map((x) => ({ issueId: x.issueId, commentId: x.commentId, start: x.start, end: x.end }));
    return [{ label: s.label.trim(), afterStepKey: s.afterStepKey, quote: d.quote, sources, cases: supportOf({ sources }) }];
  });
}

export type AcceptedChangeKind = 'added' | 'removed';

export interface AcceptedChange {
  readonly kind: AcceptedChangeKind;
  readonly afterStepKey: StepKey;
  readonly label: string;
  readonly cases: number;
}

const identity = (a: Pick<AcceptedActivity, 'afterStepKey' | 'label'>): string => `${a.afterStepKey}\u0000${a.label}`;

/** Accepted activities added or removed from version A to version B (identity: anchor step + label). */
export function diffAccepted(a: readonly AcceptedActivity[] | undefined, b: readonly AcceptedActivity[] | undefined): AcceptedChange[] {
  const before = a ?? [];
  const after = b ?? [];
  const inA = new Set(before.map(identity));
  const inB = new Set(after.map(identity));
  const row = (kind: AcceptedChangeKind) => (x: AcceptedActivity): AcceptedChange => ({ kind, afterStepKey: x.afterStepKey, label: x.label, cases: x.cases });
  return [...after.filter((x) => !inA.has(identity(x))).map(row('added')), ...before.filter((x) => !inB.has(identity(x))).map(row('removed'))];
}
