/**
 * The three gap lists (M3-01, ADR-0022), over **confirmed** mappings only:
 * - practised, not written: steps no confirmed sentence maps to (by step key, or by its activity);
 * - written, never practised: confirmed mappings counted k = 0 ("0 of n");
 * - couldn't match: sentences mapped to `none` (proposed or chosen), or rejected by the owner;
 * - agrees: the other confirmed sentences, with "k of n".
 * Proposals the owner hasn't decided yet are `pending` and in no list.
 */
import { countMapping, type CaseFacts, type Count, type StepSupport } from './count';
import type { SopMapping } from './grammar';

export type SentenceState =
  | { readonly idx: number; readonly status: 'pending'; readonly proposal: SopMapping }
  | { readonly idx: number; readonly status: 'confirmed'; readonly mapping: SopMapping }
  | { readonly idx: number; readonly status: 'rejected' };

export interface Gaps {
  readonly practisedNotWritten: readonly StepSupport[];
  readonly writtenNeverPractised: readonly { readonly idx: number; readonly n: number }[];
  readonly couldntMatch: readonly number[];
  readonly agrees: readonly ({ readonly idx: number } & Count)[];
  readonly pending: readonly number[];
}

export function gaps(states: readonly SentenceState[], steps: readonly StepSupport[], facts: readonly CaseFacts[]): Gaps {
  const covered = new Set<string>();
  const written: { idx: number; n: number }[] = [];
  const couldntMatch: number[] = [];
  const agrees: ({ idx: number } & Count)[] = [];
  const pending: number[] = [];
  for (const s of [...states].sort((a, b) => a.idx - b.idx)) {
    if (s.status === 'rejected') {
      couldntMatch.push(s.idx);
      continue;
    }
    const mapping = s.status === 'confirmed' ? s.mapping : s.proposal;
    if (mapping.kind === 'none') {
      couldntMatch.push(s.idx);
      continue;
    }
    if (s.status === 'pending') {
      pending.push(s.idx);
      continue;
    }
    if (mapping.kind === 'step') covered.add(mapping.stepKey);
    else for (const st of steps) if (st.activityId === mapping.activityId) covered.add(st.key);
    const c = countMapping(mapping, steps, facts);
    if (c === null) couldntMatch.push(s.idx);
    else if (c.k === 0) written.push({ idx: s.idx, n: c.n });
    else agrees.push({ idx: s.idx, ...c });
  }
  return { practisedNotWritten: steps.filter((st) => !covered.has(st.key)), writtenNeverPractised: written, couldntMatch, agrees, pending };
}
