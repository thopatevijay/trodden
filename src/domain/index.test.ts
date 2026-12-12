import { describe, expect, it } from 'vitest';
import { percentOf } from './index';

describe('percentOf', () => {
  it('rounds to a whole percentage', () => {
    expect(percentOf(1, 3)).toBe(33);
  });

  it('is 0 for an empty whole', () => {
    expect(percentOf(5, 0)).toBe(0);
  });
});
