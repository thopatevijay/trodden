import type { StepKey } from '../draft';
import type { IssueId } from '../ids';
import { labelProblem } from '../labelling/schema';

/**
 * Validation of comment suggestions (M3-08, ADR-0008, ADR-0012, ADR-0026). Pure. The model may only
 * propose a short label, the existing step it comes after, and spans of comments it was shown. Every
 * other thing is decided here:
 * - an unknown `afterStepKey`, a label that isn't one plain line of at most 80 characters, and a span
 *   outside its comment or longer than 280 characters are discarded;
 * - a suggestion left with no valid span is discarded;
 * - a label that copies more than 20 consecutive characters of a fetched comment is discarded, so no
 *   comment text is ever stored outside an accepted quote (ADR-0026);
 * - support is the number of distinct sampled cases with a valid span, never a number the model gave.
 * What is kept holds IDs and offsets only, never comment text.
 */

export const QUOTE_MAX = 280;
export const SUGGESTION_LABEL_MAX = 80;
/** The most suggestions kept per run, and spans per suggestion. */
export const MAX_SUGGESTIONS = 10;
export const MAX_SOURCES = 10;
/** A label may share at most this many consecutive characters with a comment. */
export const COPY_MAX = 20;

export interface SuggestionSource {
  readonly issueId: IssueId;
  readonly commentId: string;
  readonly start: number;
  readonly end: number;
}

/** What `run_suggestion` stores per item: no comment text and no count. */
export interface StoredSuggestion {
  readonly label: string;
  readonly afterStepKey: StepKey;
  readonly sources: readonly SuggestionSource[];
}

/** A comment the consumer fetched, in memory only. */
export interface FetchedComment {
  readonly issueId: string;
  readonly commentId: string;
  readonly text: string;
}

export interface SuggestionContext {
  readonly stepKeys: ReadonlySet<string>;
  readonly comments: readonly FetchedComment[];
}

export interface ValidSuggestions {
  readonly suggestions: readonly StoredSuggestion[];
  /** Suggestions and spans discarded. */
  readonly dropped: number;
}

export type Validated<T> = { readonly ok: T } | { readonly error: string };

const rec = (v: unknown): Record<string, unknown> | null => (typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : null);
const whole = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v);
const commentKey = (issueId: string, commentId: string): string => `${issueId}\u0000${commentId}`;

/** A span is valid when its comment was fetched and `0 ≤ start < end ≤ length`, `end − start ≤ 280`. */
export function spanProblem(raw: unknown, lengths: ReadonlyMap<string, number>): string | null {
  const s = rec(raw);
  if (s === null || typeof s.issueId !== 'string' || typeof s.commentId !== 'string') return 'not_a_span';
  const length = lengths.get(commentKey(s.issueId, s.commentId));
  if (length === undefined) return 'unknown_comment';
  if (!whole(s.start) || !whole(s.end) || s.start < 0 || s.end <= s.start || s.end > length) return 'out_of_range';
  if (s.end - s.start > QUOTE_MAX) return 'too_long';
  return null;
}

function sourcesOf(raw: unknown, lengths: ReadonlyMap<string, number>): { kept: SuggestionSource[]; dropped: number } {
  const list = Array.isArray(raw) ? raw : [];
  const kept: SuggestionSource[] = [];
  const seen = new Set<string>();
  let dropped = 0;
  for (const item of list) {
    const s = rec(item);
    if (s === null || spanProblem(s, lengths) !== null || kept.length >= MAX_SOURCES) {
      dropped += 1;
      continue;
    }
    const src = { issueId: s.issueId as IssueId, commentId: s.commentId as string, start: s.start as number, end: s.end as number };
    const key = `${commentKey(src.issueId, src.commentId)}:${src.start}:${src.end}`;
    if (seen.has(key)) continue;
    seen.add(key);
    kept.push(src);
  }
  return { kept, dropped };
}

/** True when `label` repeats more than `COPY_MAX` consecutive characters of any comment (case-insensitive). */
export function copiesComment(label: string, comments: readonly Pick<FetchedComment, 'text'>[]): boolean {
  const l = label.toLowerCase();
  if (l.length <= COPY_MAX) return false;
  const texts = comments.map((c) => c.text.toLowerCase());
  for (let i = 0; i + COPY_MAX < l.length; i++) {
    const w = l.slice(i, i + COPY_MAX + 1);
    if (texts.some((t) => t.includes(w))) return true;
  }
  return false;
}

/** Validates the tool arguments. No `suggestions` array is an error (the harness may retry); an empty one is valid. */
export function validateSuggestions(args: unknown, ctx: SuggestionContext): Validated<ValidSuggestions> {
  const root = rec(args);
  if (root === null || !Array.isArray(root.suggestions)) return { error: 'no_suggestions' };
  const lengths = new Map(ctx.comments.map((c) => [commentKey(c.issueId, c.commentId), c.text.length]));
  const out: StoredSuggestion[] = [];
  const seen = new Set<string>();
  let dropped = 0;
  for (const raw of root.suggestions as unknown[]) {
    const s = rec(raw);
    const label = typeof s?.label === 'string' ? s.label.trim() : null;
    const after = typeof s?.afterStepKey === 'string' ? s.afterStepKey : null;
    if (s === null || label === null || labelProblem(label, SUGGESTION_LABEL_MAX) !== null || after === null || !ctx.stepKeys.has(after) || copiesComment(label, ctx.comments) || out.length >= MAX_SUGGESTIONS) {
      dropped += 1;
      continue;
    }
    const { kept, dropped: lost } = sourcesOf(s.sources, lengths);
    dropped += lost;
    const key = `${after}\u0000${label.toLowerCase()}`;
    if (kept.length === 0 || seen.has(key)) {
      dropped += 1;
      continue;
    }
    seen.add(key);
    out.push({ label, afterStepKey: after as StepKey, sources: kept });
  }
  return { ok: { suggestions: out, dropped } };
}

/** "k of n sampled": the distinct cases with a valid span. Computed, never read from the model. */
export function supportOf(s: Pick<StoredSuggestion, 'sources'>): number {
  return new Set(s.sources.map((x) => x.issueId)).size;
}

/** A quote from a comment's text and a stored span, or null when the span no longer fits (the comment changed). */
export function quoteOf(text: string, src: Pick<SuggestionSource, 'start' | 'end'>): string | null {
  if (src.start < 0 || src.end <= src.start || src.end > text.length || src.end - src.start > QUOTE_MAX) return null;
  return text.slice(src.start, src.end);
}
