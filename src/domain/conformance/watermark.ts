/**
 * The reconciler's per-version watermark (ADR-0020, design response to M3-11; BL-01 7723258325): the
 * time from which the next hourly pass must read resolved issues. Pure arithmetic, no I/O (ADR-0001).
 */

/** Issues the search index has not caught yet: the next pass re-reads this much before the pass start. */
export const INDEX_LAG_MS = 15 * 60 * 1000;
/** An unchecked resolution holds the window open this long; after it, the pass gives up pinning it. */
export const PIN_MAX_MS = 24 * 60 * 60 * 1000;

/** Where a pass starts reading: the watermark, never before the version's approval. */
export function sweepSince(approvedAt: number, watermark: number | null): number {
  return watermark === null ? approvedAt : Math.max(approvedAt, watermark);
}

export interface PassOutcome {
  /** Epoch ms when the pass started. */
  readonly startedAt: number;
  /** The search hit its page cap: older-first catch-up continues next pass. */
  readonly capped: boolean;
  /** The newest resolution read (the last, oldest-first), or null when none. */
  readonly lastReadAt: number | null;
  /** Resolution times of the issues read that still have no check (just enqueued). */
  readonly unchecked: readonly number[];
}

/**
 * The watermark after a **successful** pass (search, split and enqueue all done; a failed pass keeps
 * the old one, so the next pass reads the whole gap). It is the last resolution read when capped,
 * else the pass start minus the index lag, and never past an unchecked resolution under `PIN_MAX_MS`
 * old. Older unchecked ones are `abandoned`: still enqueued this pass, no longer pinned.
 */
export function nextWatermark(o: PassOutcome): { readonly at: number; readonly abandoned: number } {
  const base = o.capped && o.lastReadAt !== null ? o.lastReadAt : o.startedAt - INDEX_LAG_MS;
  const young = o.unchecked.filter((t) => t >= o.startedAt - PIN_MAX_MS);
  return { at: Math.min(base, ...young), abandoned: o.unchecked.length - young.length };
}
