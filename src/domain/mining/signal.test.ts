import { describe, expect, it } from 'vitest';
import { mine } from './index';
import { repeat } from './testkit';

describe('not enough signal', () => {
  it('29 cases → not-enough-signal with cases = 29', () => {
    expect(mine(repeat(1, 29, ['1', '2', '3', '4']))).toEqual({
      kind: 'not-enough-signal',
      cases: 29,
      activities: 4,
      needCases: 30,
      needActivities: 3,
    });
  });

  it('30 cases with only 2 distinct activities → not-enough-signal with activities = 2', () => {
    expect(mine(repeat(1, 30, ['1', '2']))).toEqual({
      kind: 'not-enough-signal',
      cases: 30,
      activities: 2,
      needCases: 30,
      needActivities: 3,
    });
  });

  it('counts activities after collapse: a quick flip does not add one', () => {
    const flip = [{ s: '1', at: 0 }, { s: '9', at: 60_000 }, { s: '1', at: 120_000 }, { s: '2', at: 3_600_000 }];
    expect(mine(repeat(1, 30, flip))).toMatchObject({ kind: 'not-enough-signal', activities: 2 });
  });

  it('30 cases and 3 activities is enough', () => {
    expect(mine(repeat(1, 30, ['1', '2', '3'])).kind).toBe('mined');
  });

  it('an empty log is not enough signal, not an error', () => {
    expect(mine([])).toMatchObject({ kind: 'not-enough-signal', cases: 0, activities: 0 });
  });
});
