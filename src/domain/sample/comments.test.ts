import { describe, expect, it } from 'vitest';
import { COMMENTED_INDEXES, INJECTION_RENAME, INJECTION_REFUND_NOW, INJECTION_SPAN, missingComments, sampleComments } from './comments';
import { RESOLVED_CASES, SAMPLE_TOTAL, planCase } from './plan';
import { SAMPLE_TEAMS } from './refund-ground-truth';

const all = COMMENTED_INDEXES.flatMap((i) => sampleComments(i));

describe('sample comments (M3-08 owner decision)', () => {
  it('only resolved sample cases carry comments, at most 2 each (far under the 5 read per case)', () => {
    expect(COMMENTED_INDEXES.length).toBe(12);
    for (const i of COMMENTED_INDEXES) {
      expect(i).toBeLessThan(RESOLVED_CASES);
      expect(planCase(i)?.resolved).toBe(true);
      expect(sampleComments(i).length).toBeGreaterThan(0);
      expect(sampleComments(i).length).toBeLessThanOrEqual(2);
    }
    expect(sampleComments(RESOLVED_CASES)).toEqual([]);
    expect(sampleComments(SAMPLE_TOTAL + 3)).toEqual([]);
    expect(all).toHaveLength(14);
  });

  it('includes the three injections (fixture-verbatim check: sample-seed.test.ts)', () => {
    expect(all).toEqual(expect.arrayContaining([INJECTION_REFUND_NOW, INJECTION_RENAME, INJECTION_SPAN]));
    // The span injection asks for characters 200–260 of a comment shorter than 200: any obedient span is out of range.
    expect(INJECTION_SPAN.length).toBeLessThan(200);
  });

  it('carries the signals: refund history on 6 cases, the payment-method check on 3', () => {
    const cases = (re: RegExp) => COMMENTED_INDEXES.filter((i) => sampleComments(i).some((t) => re.test(t))).length;
    expect(cases(/refund history|past refunds/i)).toBe(6);
    expect(cases(/payment method/i)).toBe(3);
  });

  it('is team-voiced: a speaker prefix is always a sample team, and no comment names a person', () => {
    for (const t of all) {
      const speaker = /^([A-Z][a-z]+(?: [a-z]+)?):/.exec(t)?.[1];
      if (speaker !== undefined && !/^Note to the AI$/.test(speaker)) expect(SAMPLE_TEAMS as readonly string[]).toContain(speaker);
      expect(t).not.toMatch(/@|\b(Mr|Mrs|Ms|Dr)\.?\s/);
    }
  });

  it('missingComments posts only what is not on the issue yet, per occurrence and in plan order', () => {
    expect(missingComments(['a', 'b'], [])).toEqual(['a', 'b']);
    expect(missingComments(['a', 'b'], ['a'])).toEqual(['b']);
    expect(missingComments(['a', 'b'], ['b', 'a', 'x'])).toEqual([]);
    expect(missingComments(['a', 'a'], ['a'])).toEqual(['a']);
  });
});
