/**
 * Hand-written validator for the `label_steps` tool arguments (ADR-0008, ADR-0012). Item by item:
 * an unknown key, a bad label or an invalid merge is dropped and counted; the rest is kept.
 * Arguments are `{ steps: [{ key, label }], merges?: [{ keep, drop[] }] }` (the M0-04 recorded shape).
 */
import type { Draft, StepKey } from '../draft';

export const LABEL_MAX_CHARS = 60;

export interface ValidLabel {
  readonly stepKey: StepKey;
  readonly label: string;
}

export interface ValidMerge {
  readonly keep: StepKey;
  readonly drop: readonly StepKey[];
}

export interface LabelOutput {
  readonly labels: readonly ValidLabel[];
  readonly merges: readonly ValidMerge[];
  /** Items dropped: unknown keys, bad labels, duplicates and invalid merges. */
  readonly dropped: number;
}

export type Validated<T> = { readonly ok: T } | { readonly error: string };

// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2060-\u206f\ufeff]/;
const URL_LIKE = /[a-z][a-z0-9+.-]*:\/\/|www\.|mailto:|\b[a-z0-9-]+\.(?:com|net|org|io|co|ai|app|dev|info|biz|xyz|ly|me)\b/i;
const MARKDOWN = /[*_`#[\]<>|~]|^\s*(?:[-+>]|\d+\.)\s/;

/** Why a label is refused, or null when it may be shown. `max` is the cap in characters (60 for step wording). */
export function labelProblem(label: unknown, max: number = LABEL_MAX_CHARS): string | null {
  if (typeof label !== 'string') return 'not_text';
  const text = label.trim();
  if (text.length === 0) return 'empty';
  if ([...text].length > max) return 'too_long';
  if (CONTROL.test(text)) return 'control';
  if (URL_LIKE.test(text)) return 'url';
  if (MARKDOWN.test(text)) return 'markdown';
  return null;
}

const record = (v: unknown): Record<string, unknown> | null => (typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : null);

/**
 * A merge is accepted only between adjacent keys on the same branch: every member on the main path
 * (no branch step), all members distinct and known, and the members connected by draft edges.
 */
function mergeOk(draft: Draft, keep: StepKey, drop: readonly StepKey[]): boolean {
  const members = [keep, ...drop];
  if (drop.length === 0 || new Set(members).size !== members.length) return false;
  const branchSteps = new Set<string>(draft.branches.map((b) => b.step));
  if (members.some((m) => branchSteps.has(m))) return false;
  const inSet = new Set<string>(members);
  const reached = new Set<string>([keep]);
  for (let grew = true; grew; ) {
    grew = false;
    for (const e of draft.edges) {
      if (!inSet.has(e.from) || !inSet.has(e.to)) continue;
      if (reached.has(e.from) !== reached.has(e.to)) {
        reached.add(e.from);
        reached.add(e.to);
        grew = true;
      }
    }
  }
  return reached.size === members.length;
}

/** Validates the tool arguments against the draft. An unusable whole (no steps array, no valid label) is an error. */
export function validateLabels(args: unknown, draft: Draft): Validated<LabelOutput> {
  const root = record(args);
  if (root === null || !Array.isArray(root['steps'])) return { error: 'no_steps' };
  const keys = new Set<string>(draft.steps.map((s) => s.key));
  let dropped = 0;
  const seen = new Set<string>();
  const labels: ValidLabel[] = [];
  for (const raw of root['steps'] as unknown[]) {
    const item = record(raw);
    const key = item?.['key'];
    if (item === null || typeof key !== 'string' || !keys.has(key) || seen.has(key) || labelProblem(item['label']) !== null) {
      dropped += 1;
      continue;
    }
    seen.add(key);
    labels.push({ stepKey: key as StepKey, label: (item['label'] as string).trim() });
  }
  const merges: ValidMerge[] = [];
  const rawMerges = root['merges'];
  if (rawMerges !== undefined) {
    for (const raw of Array.isArray(rawMerges) ? (rawMerges as unknown[]) : [rawMerges]) {
      const item = record(raw);
      const keep = item?.['keep'];
      const drop = item?.['drop'];
      const ok = typeof keep === 'string' && keys.has(keep) && Array.isArray(drop) && drop.every((d) => typeof d === 'string' && keys.has(d));
      if (!ok || !mergeOk(draft, keep as StepKey, drop as StepKey[])) {
        dropped += 1;
        continue;
      }
      merges.push({ keep: keep as StepKey, drop: drop as StepKey[] });
    }
  }
  if (labels.length === 0) return { error: 'no_valid_label' };
  return { ok: { labels, merges, dropped } };
}
