import { describe, expect, it } from 'vitest';
import type { ProcedureId, RunId } from '../ids';
import { validateDraft } from '../invariants';
import { directlyFollows, naiveDraft } from './naiveDfg';
import { makeCase, repeat, shuffled } from './testkit';

const ids = { runId: 'r1' as RunId, procedureId: 'p1' as ProcedureId };
const s = (id: string) => `status:${id}`;

describe('naive directly-follows graph', () => {
  it('counts distinct cases per transition and skips self-transitions', () => {
    const cases = [makeCase(1, ['1', '2', '3', '2', '3']), makeCase(2, ['1', '2', '2', '3'])];
    expect(directlyFollows(cases)).toEqual([
      { from: s('1'), to: s('2'), cases: ['1', '2'] },
      { from: s('2'), to: s('3'), cases: ['1', '2'] },
      { from: s('3'), to: s('2'), cases: ['1'] },
    ]);
  });

  it('builds one step per activity, ordered by median first position, with n of N and evidence; passes validateDraft', () => {
    const log = [...repeat(1, 6, ['1', '2', '3', '4']), ...repeat(100, 2, ['1', '3', '5', '4'])];
    const d = naiveDraft(log, ids);
    expect(d.steps.map((st) => [st.key, st.support.n, st.support.N])).toEqual([
      [s('1'), 8, 8],
      [s('2'), 6, 8],
      [s('3'), 8, 8],
      [s('5'), 2, 8],
      [s('4'), 8, 8],
    ]);
    expect(d.steps.find((st) => st.key === s('5'))?.evidenceKeys).toEqual(['100', '101']);
    expect(validateDraft(d)).toEqual([]);
    expect(d.edges.find((e) => e.from === s('3') && e.to === s('4'))).toEqual({ from: s('3'), to: s('4'), cases: 6 });
  });

  it('is deterministic for the same input in any order', () => {
    const log = [...repeat(1, 5, ['1', '2', '3']), ...repeat(50, 3, ['1', '3', '2', '3'])];
    const expected = naiveDraft(log, ids);
    for (let seed = 1; seed <= 10; seed++) expect(naiveDraft(shuffled(log, seed), ids)).toEqual(expected);
  });
});
