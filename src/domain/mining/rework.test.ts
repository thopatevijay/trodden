import { describe, expect, it } from 'vitest';
import { mine } from './index';
import { collapseCase, reworkLoops } from './rework';
import { DEFAULT_FLIP_WINDOW_MS } from './types';
import { HOUR, MINUTE, makeCase, repeat } from './testkit';

const W = DEFAULT_FLIP_WINDOW_MS;
const s = (id: string) => `status:${id}`;

describe('quick flips', () => {
  it('A→B→A within 10 minutes collapses to A', () => {
    const c = makeCase(1, [{ s: '1', at: 0 }, { s: '2', at: HOUR }, { s: '1', at: HOUR + 5 * MINUTE }, { s: '3', at: 2 * HOUR }]);
    expect(collapseCase(c, W)).toMatchObject({ trace: [s('1'), s('3')], loops: [] });
  });

  it('the same flip 2 hours apart does not collapse: it is a reopen', () => {
    const c = makeCase(1, [{ s: '1', at: 0 }, { s: '2', at: HOUR }, { s: '1', at: 3 * HOUR }, { s: '3', at: 4 * HOUR }]);
    expect(collapseCase(c, W)).toMatchObject({ trace: [s('1'), s('2'), s('3')], loops: [{ from: s('2'), to: s('1') }] });
  });

  it('exactly the window still collapses; one ms over does not', () => {
    const at = (gap: number) => makeCase(1, [{ s: '1', at: 0 }, { s: '2', at: HOUR }, { s: '1', at: HOUR + gap }]);
    expect(collapseCase(at(W), W).trace).toEqual([s('1')]);
    expect(collapseCase(at(W + 1), W).trace).toEqual([s('1'), s('2')]);
  });

  it('chained flips collapse, and the window is a parameter', () => {
    const c = makeCase(1, [{ s: '1', at: 0 }, { s: '2', at: 60_000 }, { s: '1', at: 120_000 }, { s: '3', at: 180_000 }, { s: '1', at: 240_000 }]);
    expect(collapseCase(c, W).trace).toEqual([s('1')]);
    expect(collapseCase(c, 0).trace).toEqual([s('1'), s('2'), s('3')]);
  });
});

describe('reopens', () => {
  it('a return to an earlier step is a loop; moving forward again is not', () => {
    const c = makeCase(1, ['1', '2', '3', '2', '3', '4']);
    expect(collapseCase(c, W)).toMatchObject({ trace: [s('1'), s('2'), s('3'), s('4')], loops: [{ from: s('3'), to: s('2') }] });
  });

  it('counts a loop once per case, in distinct cases', () => {
    const cases = [makeCase(1, ['1', '2', '1', '2', '1', '3']), makeCase(2, ['1', '2', '1', '3']), makeCase(3, ['1', '2', '3'])];
    expect(reworkLoops(cases.map((c) => collapseCase(c, W)))).toEqual([
      { from: s('2'), to: s('1'), cases: 2, evidenceKeys: ['1', '2'] },
    ]);
  });

  it('mine(): a reopen produces one ReworkLoop with its case count and no new step', () => {
    const log = [...repeat(1, 30, ['1', '2', '3', '4']), ...repeat(101, 6, ['1', '2', '3', '2', '3', '4'])];
    const r = mine(log);
    expect(r.kind).toBe('mined');
    if (r.kind !== 'mined') return;
    expect(r.reworkLoops).toHaveLength(1);
    expect(r.reworkLoops[0]).toMatchObject({ from: s('3'), to: s('2'), cases: 6 });
    expect(r.spine.map((st) => st.activityId)).toEqual([s('1'), s('2'), s('3'), s('4')]);
    expect(r.variants).toHaveLength(1);
    expect(r.branchCandidates).toEqual([]);
  });
});
