import { compareIds } from '../ids';

/**
 * The cases whose comments are read (M3-08, ADR-0020): at most `SAMPLE_MAX`, chosen deterministically
 * by issue ID (FNV-1a order), so the same run always samples the same cases and the sample is spread
 * over the run rather than its oldest issues. Pure.
 */
export const SAMPLE_MAX = 50;

function fnv1a(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h;
}

/** Up to `max` distinct IDs, in ID order. */
export function sampleCases<T extends string>(issueIds: readonly T[], max: number = SAMPLE_MAX): T[] {
  const distinct = [...new Set(issueIds)];
  const picked = distinct
    .map((id) => ({ id, h: fnv1a(id) }))
    .sort((a, b) => a.h - b.h || compareIds(a.id, b.id))
    .slice(0, Math.max(0, max))
    .map((x) => x.id);
  return picked.sort(compareIds);
}
