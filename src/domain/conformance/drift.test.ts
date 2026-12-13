import { describe, expect, it } from 'vitest';
import { DEFAULT_DRIFT, effectiveVerdict, evaluateDrift, NO_DECISIONS, parseThreshold, windowFor, type DriftCheck } from './drift';
import { conformanceRate } from './rate';

const LEGAL = 'skipped:status:10404';
const APPROVED = 1_000;
/** Checks resolved at APPROVED + 1…, one per entry: `true` = skipped the legal check, `false` = conforming. */
function checks(pattern: readonly (boolean | 'wc')[], start = APPROVED + 1, firstId = 100): DriftCheck[] {
  return pattern.map((p, i) => ({
    issueId: String(firstId + i),
    resolvedAt: start + i,
    verdict: p === 'wc' ? 'workflow_changed' : p ? 'deviating' : 'conforming',
    deviationKeys: p === true ? [LEGAL] : [],
  }));
}
const pattern = (skips: number, total = 10): boolean[] => Array.from({ length: total }, (_, i) => i < skips);

describe('evaluateDrift (k of the last N, default 3 of 10)', () => {
  it('2 of 10 → no alert', () => {
    expect(evaluateDrift(checks(pattern(2)), APPROVED, NO_DECISIONS)).toEqual([]);
  });

  it('3 of 10 → an alert, with window_end the newest check in the window', () => {
    expect(evaluateDrift(checks(pattern(3)), APPROVED, NO_DECISIONS)).toEqual([{ deviationKey: LEGAL, k: 3, windowN: 10, windowEnd: APPROVED + 10 }]);
  });

  it('6 of 10 (the M3-05 shape) → exactly one hit for the legal-check key', () => {
    const hits = evaluateDrift(checks([true, false, true, true, false, true, false, true, true, false]), APPROVED, NO_DECISIONS);
    expect(hits).toEqual([{ deviationKey: LEGAL, k: 6, windowN: 10, windowEnd: APPROVED + 10 }]);
  });

  it('continued drift → still one hit per key (the adapter keeps one open alert; window_end moves)', () => {
    const more = checks([...pattern(6), true, true, true, true, true]);
    const hits = evaluateDrift(more, APPROVED, NO_DECISIONS);
    expect(hits).toHaveLength(1);
    expect(hits[0]).toMatchObject({ deviationKey: LEGAL, windowN: 10, windowEnd: APPROVED + 15 });
  });

  it('counts only the last N: old skips slide out of the window', () => {
    expect(evaluateDrift(checks([...pattern(3), ...pattern(0, 10)]), APPROVED, NO_DECISIONS)).toEqual([]);
  });

  it('only cases resolved after approval count', () => {
    expect(evaluateDrift(checks(pattern(5), APPROVED - 10), APPROVED, NO_DECISIONS)).toEqual([]);
  });

  it('after reconfirm the window restarts for that key: earlier skips no longer count', () => {
    const all = checks(pattern(6));
    const reconfirmed = { restartAt: { [LEGAL]: APPROVED + 10 }, exceptions: new Set<string>() };
    expect(evaluateDrift(all, APPROVED, reconfirmed)).toEqual([]);
    const later = [...all, ...checks([true, false, true, true], APPROVED + 11, 200)];
    expect(evaluateDrift(later, APPROVED, reconfirmed)).toEqual([{ deviationKey: LEGAL, k: 3, windowN: 4, windowEnd: APPROVED + 14 }]);
    expect(windowFor(LEGAL, later, APPROVED, reconfirmed, 10).checks.map((c) => c.issueId)).toEqual(['200', '201', '202', '203']);
  });

  it('an exception key is ignored, and its checks count as conforming for the rate', () => {
    const all = checks(pattern(6));
    const exceptions = new Set([LEGAL]);
    expect(evaluateDrift(all, APPROVED, { restartAt: {}, exceptions })).toEqual([]);
    expect(conformanceRate(all.map((c) => effectiveVerdict(c, exceptions)))).toMatchObject({ conforming: 10, checked: 10, rate: 1 });
    const mixed: DriftCheck = { issueId: '1', resolvedAt: APPROVED + 1, verdict: 'deviating', deviationKeys: [LEGAL, 'extra:status:7'] };
    expect(effectiveVerdict(mixed, exceptions)).toBe('deviating');
  });

  it('workflow_changed checks never alert and are not in the window', () => {
    const all = checks(['wc', 'wc', 'wc', 'wc', true, true, false]);
    expect(evaluateDrift(all, APPROVED, NO_DECISIONS)).toEqual([]);
    expect(windowFor(LEGAL, all, APPROVED, NO_DECISIONS, 10).checks).toHaveLength(3);
  });

  it('several keys alert independently, sorted by key', () => {
    const two: DriftCheck[] = Array.from({ length: 4 }, (_, i) => ({ issueId: String(i), resolvedAt: APPROVED + 1 + i, verdict: 'deviating', deviationKeys: ['order:status:3', LEGAL] }));
    expect(evaluateDrift(two, APPROVED, NO_DECISIONS).map((h) => h.deviationKey)).toEqual(['order:status:3', LEGAL]);
  });

  it('a custom threshold, and invalid settings fall back to 3 of 10', () => {
    expect(evaluateDrift(checks(pattern(2, 5)), APPROVED, NO_DECISIONS, { k: 2, n: 5 })).toHaveLength(1);
    expect(parseThreshold({ k: 2, n: 5 })).toEqual({ k: 2, n: 5 });
    for (const bad of [null, {}, { k: 0, n: 10 }, { k: 11, n: 10 }, { k: 3, n: 2 }, { k: 3, n: 51 }, { k: 2.5, n: 10 }, 'x']) expect(parseThreshold(bad)).toEqual(DEFAULT_DRIFT);
  });
});
