/**
 * Pure domain core (ADR-0001): no Forge, SDK or I/O imports.
 * Placeholder until M1-02 lands the real types; it exists so the lint/typecheck/test chain is proven.
 */

/** Share of `part` in `whole` as a whole-number percentage (0 when `whole` is 0). */
export function percentOf(part: number, whole: number): number {
  if (whole <= 0) return 0;
  return Math.round((part / whole) * 100);
}
