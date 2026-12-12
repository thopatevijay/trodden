import { describe, expect, it } from 'vitest';
import { filterEdges } from './filter';
import { mine } from './index';
import { MiningOptionsError, type DfgEdge, type Mined, type MiningResult } from './types';
import { repeat } from './testkit';

const s = (id: string) => `status:${id}`;
const mined = (r: MiningResult): Mined => {
  if (r.kind !== 'mined') throw new Error(`expected mined, got ${r.kind}`);
  return r;
};
const has = (edges: readonly DfgEdge[], from: string, to: string) => edges.some((e) => e.from === from && e.to === to);
const spineIds = (r: Mined) => r.spine.map((st) => st.activityId);

describe.each([0.05, 0.1])('edge filter at θ = %s', (theta) => {
  it('an edge seen in 1 case is dropped and listed in filteredEdges', () => {
    const r = mined(mine([...repeat(1, 39, ['1', '2', '3', '4']), ...repeat(100, 1, ['1', '3', '4'])], { theta }));
    expect(has(r.filteredEdges, s('1'), s('3'))).toBe(true);
    expect(has(r.edges, s('1'), s('3'))).toBe(false);
    expect(spineIds(r)).toEqual([s('1'), s('2'), s('3'), s('4')]);
  });
});

describe('θ rule (edge has ≥ 2 cases but < θ × outgoing cases of its source)', () => {
  it('θ = 0.05: 4 of 100 outgoing cases (threshold 5) is dropped', () => {
    const r = mined(mine([...repeat(1, 96, ['1', '2', '3', '4']), ...repeat(200, 4, ['1', '9', '3', '4'])], { theta: 0.05 }));
    expect(r.filteredEdges.find((e) => e.from === s('1') && e.to === s('9'))).toMatchObject({ cases: 4 });
    expect(spineIds(r)).not.toContain(s('9'));
    expect(r.branchCandidates).toEqual([]);
  });

  it('θ = 0.10: 5 of 60 outgoing cases (threshold 6) is dropped, though θ = 0.05 keeps it', () => {
    const log = [...repeat(1, 55, ['1', '2', '3', '4']), ...repeat(200, 5, ['1', '9', '3', '4'])];
    const strict = mined(mine(log, { theta: 0.1 }));
    expect(has(strict.filteredEdges, s('1'), s('9'))).toBe(true);
    expect(spineIds(strict)).not.toContain(s('9'));
    const loose = mined(mine(log, { theta: 0.05 }));
    expect(has(loose.edges, s('1'), s('9'))).toBe(true);
    expect(loose.branchCandidates.map((b) => b.step.activityId)).toEqual([s('9')]);
  });

  it('an edge exactly at the threshold is kept (the rule is "below", not "at or below")', () => {
    // θ = 0.05 of 60 outgoing cases = 3.
    const r = mined(mine([...repeat(1, 57, ['1', '2', '3', '4']), ...repeat(200, 3, ['1', '9', '3', '4'])], { theta: 0.05 }));
    expect(has(r.edges, s('1'), s('9'))).toBe(true);
  });
});

describe('options', () => {
  const log = repeat(1, 30, ['1', '2', '3']);

  it.each([0.04, 0.049, 0.11, 0, 1, -0.05, Number.NaN])('θ = %s throws MiningOptionsError', (theta) => {
    expect(() => mine(log, { theta })).toThrow(MiningOptionsError);
    try {
      mine(log, { theta });
    } catch (e) {
      expect(e).toMatchObject({ code: 'mining-options-invalid', option: 'theta' });
    }
  });

  it('θ = 0.05 and 0.10 are accepted, and filterEdges checks θ too', () => {
    expect(mine(log, { theta: 0.05 }).kind).toBe('mined');
    expect(mine(log, { theta: 0.1 }).kind).toBe('mined');
    expect(() => filterEdges([], 0.2)).toThrow(MiningOptionsError);
  });

  it('a negative or non-finite flip window throws MiningOptionsError', () => {
    expect(() => mine(log, { flipWindowMs: -1 })).toThrow(MiningOptionsError);
    expect(() => mine(log, { flipWindowMs: Number.POSITIVE_INFINITY })).toThrow(MiningOptionsError);
  });
});

describe('reachability after the filter (ADR-0007 amendment, BL-01)', () => {
  // 94 × 1→2; 3 × 1→2→9; 3 × 1→9. Both in-edges of 9 (3 cases each) fall under θ = 0.05, but
  // 9 → end (6 cases) passes the filter on its own: it must not stay kept.
  const log = [...repeat(1, 94, ['1', '2']), ...repeat(200, 3, ['1', '2', '9']), ...repeat(300, 3, ['1', '9'])];

  it('a kept-weight edge out of an activity with no kept in-edge is dropped and reported', () => {
    const r = mined(mine(log, { theta: 0.05 }));
    expect(has(r.filteredEdges, s('1'), s('9'))).toBe(true);
    expect(has(r.filteredEdges, s('2'), s('9'))).toBe(true);
    expect(has(r.edges, s('9'), 'end')).toBe(false);
    expect(r.filteredEdges.find((e) => e.from === s('9') && e.to === 'end')).toMatchObject({ cases: 6 });
    expect(r.branchCandidates).toEqual([]);
    expect(spineIds(r)).toEqual([s('1'), s('2')]);
  });

  it('every kept edge starts at start or at a node some kept edge reaches', () => {
    const r = mined(mine(log, { theta: 0.05 }));
    const reached = new Set<string>(['start', ...r.edges.map((e) => e.to)]);
    expect(r.edges.every((e) => reached.has(e.from))).toBe(true);
  });
});
