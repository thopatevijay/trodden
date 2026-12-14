/**
 * The SOP sentence splitter (M3-01, ADR-0022): deterministic, no language model. A pasted SOP is split
 * on line breaks, list markers (bullets, numbers, letters) and sentence ends (`.`, `!`, `?`, `。`, `！`,
 * `？`, `।`). Text over a cap is refused with a typed error, never truncated. Each sentence keeps a
 * stable index and a content hash, so a decision can be tied to the exact sentence it was made on.
 */

export const SOP_MAX_CHARS = 20_000;
export const SOP_MAX_SENTENCES = 150;

export interface Sentence {
  /** 0-based position in the SOP. */
  readonly idx: number;
  readonly text: string;
  /** FNV-1a 32-bit of the normalised text, 8 hex digits. */
  readonly hash: string;
}

export type SplitError = 'empty' | 'too_long' | 'too_many_sentences';
export type SplitResult = { readonly ok: true; readonly sentences: readonly Sentence[] } | { readonly ok: false; readonly error: SplitError; readonly limit?: number; readonly actual?: number };

/** A list marker at the start of a line: "-", "*", "•", "1.", "1)", "(a)", "a.", "a)". */
const LIST_MARKER = /^\s*(?:[-*•‣◦·–—]|\(?\d{1,3}[.)]|\(?[a-zA-Z][.)])\s+/u;
/** A sentence end: Latin terminators followed by space, or CJK/Devanagari ones (no space needed). */
const SENTENCE_END = /(?<=[.!?])\s+(?=\S)|(?<=[。！？।])/u;
/** Latin abbreviations that end in a full stop but do not end a sentence. */
const ABBREVIATION = /(?:^|\s)(?:e\.g|i\.e|etc|vs|approx|no|dept|mr|mrs|ms|dr|inc|ltd)\.$/i;

const normalise = (s: string): string => s.normalize('NFC').replace(/\s+/g, ' ').trim();

export function fnv1a(text: string): string {
  let h = 0x811c9dc5;
  for (const ch of text) {
    const c = ch.codePointAt(0) ?? 0;
    h ^= c & 0xff;
    h = Math.imul(h, 0x01000193) >>> 0;
    if (c > 0xff) {
      h ^= c >>> 8;
      h = Math.imul(h, 0x01000193) >>> 0;
    }
  }
  return h.toString(16).padStart(8, '0');
}

/** Splits one line into sentences, re-joining a split that only follows an abbreviation. */
function splitLine(line: string): string[] {
  const parts = line.split(SENTENCE_END).map(normalise).filter((p) => p !== '');
  const out: string[] = [];
  for (const p of parts) {
    const prev = out[out.length - 1];
    if (prev !== undefined && ABBREVIATION.test(prev)) out[out.length - 1] = `${prev} ${p}`;
    else out.push(p);
  }
  return out;
}

export function splitSop(text: string): SplitResult {
  if ([...text].length > SOP_MAX_CHARS) return { ok: false, error: 'too_long', limit: SOP_MAX_CHARS, actual: [...text].length };
  const texts = text
    .split(/\r\n|[\r\n\u2028\u2029]/)
    .map((line) => line.replace(LIST_MARKER, ''))
    .flatMap(splitLine)
    .filter((s) => /[\p{L}\p{N}]/u.test(s));
  if (texts.length === 0) return { ok: false, error: 'empty' };
  if (texts.length > SOP_MAX_SENTENCES) return { ok: false, error: 'too_many_sentences', limit: SOP_MAX_SENTENCES, actual: texts.length };
  return { ok: true, sentences: texts.map((t, idx) => ({ idx, text: t, hash: fnv1a(t) })) };
}
