import { describe, expect, it } from 'vitest';
import { INDEX_LAG_MS, nextWatermark, PIN_MAX_MS, sweepSince } from './watermark';

const T = Date.UTC(2026, 11, 15, 12, 0);

describe('reconciler watermark (ADR-0020 design response to M3-11)', () => {
  it('reads from approval without a watermark, and never before approval with one', () => {
    expect(sweepSince(T - 5, null)).toBe(T - 5);
    expect(sweepSince(T - 5, T - 9)).toBe(T - 5);
    expect(sweepSince(T - 5, T)).toBe(T);
  });

  it('an uncapped pass with everything checked moves to the pass start minus the index lag', () => {
    expect(nextWatermark({ startedAt: T, capped: false, lastReadAt: T - 1000, unchecked: [] })).toEqual({ at: T - INDEX_LAG_MS, abandoned: 0 });
    expect(nextWatermark({ startedAt: T, capped: false, lastReadAt: null, unchecked: [] })).toEqual({ at: T - INDEX_LAG_MS, abandoned: 0 });
  });

  it('a capped pass continues from the last resolution read (oldest-first catch-up makes progress)', () => {
    expect(nextWatermark({ startedAt: T, capped: true, lastReadAt: T - 3 * PIN_MAX_MS, unchecked: [] })).toEqual({ at: T - 3 * PIN_MAX_MS, abandoned: 0 });
  });

  it('an unchecked resolution under 24 h old pins it; older ones are abandoned, not pinned', () => {
    expect(nextWatermark({ startedAt: T, capped: false, lastReadAt: T, unchecked: [T - 2 * 60 * 60 * 1000] }).at).toBe(T - 2 * 60 * 60 * 1000);
    expect(nextWatermark({ startedAt: T, capped: false, lastReadAt: T, unchecked: [T - PIN_MAX_MS - 1, T - 60 * 60 * 1000] })).toEqual({ at: T - 60 * 60 * 1000, abandoned: 1 });
  });
});
