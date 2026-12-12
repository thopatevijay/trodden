import { describe, expect, it } from 'vitest';
import { mine } from './index';
import { outlierThreshold } from './variants';
import { repeat } from './testkit';

const s = (id: string) => `status:${id}`;

describe('variants and outliers', () => {
  // N = 60, so the outlier threshold is max(2, 3) = 3.
  const log = [
    ...repeat(1, 40, ['1', '2', '3', '4']),
    ...repeat(100, 15, ['1', '5', '3', '4']),
    ...repeat(200, 3, ['1', '2', '4']),
    ...repeat(300, 2, ['1', '3', '2', '4']),
  ];

  it('are sorted by count, then trace, and their counts sum to N', () => {
    const r = mine(log);
    if (r.kind === 'not-enough-signal') throw new Error('unexpected');
    expect(r.variants.map((v) => [v.cases, v.trace])).toEqual([
      [40, [s('1'), s('2'), s('3'), s('4')]],
      [15, [s('1'), s('5'), s('3'), s('4')]],
      [3, [s('1'), s('2'), s('4')]],
      [2, [s('1'), s('3'), s('2'), s('4')]],
    ]);
    expect(r.variants.reduce((sum, v) => sum + v.cases, 0)).toBe(r.N);
    expect(r.N).toBe(60);
  });

  it('a variant below max(2, 5% N) is an outlier with its issue IDs, and N is unchanged', () => {
    const r = mine(log);
    if (r.kind !== 'mined') throw new Error('unexpected');
    expect(outlierThreshold(60)).toBe(3);
    expect(r.variants.map((v) => v.outlier)).toEqual([false, false, false, true]);
    expect(r.outliers).toEqual(['300', '301']);
    expect(r.N).toBe(60);
    expect(r.spine.every((st) => st.support.N === 60)).toBe(true);
    // Outlier cases still count towards each step's support.
    expect(r.spine.find((st) => st.activityId === s('3'))?.support.n).toBe(57);
  });

  it('ties on count break on the trace order', () => {
    const r = mine([...repeat(1, 15, ['1', '3', '4']), ...repeat(100, 15, ['1', '2', '4'])]);
    if (r.kind !== 'mined') throw new Error('unexpected');
    expect(r.variants.map((v) => v.trace[1])).toEqual([s('2'), s('3')]);
    expect(r.spine.map((st) => st.activityId)).toEqual([s('1'), s('2'), s('4')]);
  });

  it('uses 5% of N above 40 cases', () => {
    expect(outlierThreshold(40)).toBe(2);
    expect(outlierThreshold(100)).toBe(5);
  });
});
