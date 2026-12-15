import { UNPUBLISHABLE_REASONS, type UnpublishableReason } from './principals';

/**
 * A version's Teamwork Graph status (ADR-0025 amended): a column pair on the version row, never a
 * state machine. `twg_status` keeps M2-08's ENUM; `twg_reason` carries the detail. The audience
 * fingerprint (`key`) lets the consumer and the sweep tell "nothing changed" from "republish".
 */
export type TwgStatus =
  | { readonly kind: 'pending' }
  | { readonly kind: 'done'; readonly key: string }
  | { readonly kind: 'not_connected' }
  | { readonly kind: 'unpublishable'; readonly reason: UnpublishableReason; readonly key: string }
  | { readonly kind: 'failed'; readonly code: string }
  | { readonly kind: 'retired' };

export type TwgColumn = 'pending' | 'done' | 'failed' | 'not_published';
export interface TwgColumns {
  readonly status: TwgColumn;
  readonly reason: string | null;
}

/** `twg_reason` is VARCHAR(500); a code or key never comes near it, but cap anyway. */
const REASON_MAX = 500;

export function encodeStatus(s: TwgStatus): TwgColumns {
  switch (s.kind) {
    case 'pending':
      return { status: 'pending', reason: null };
    case 'done':
      return { status: 'done', reason: `audience:${s.key}` };
    case 'not_connected':
      return { status: 'not_published', reason: 'not_connected' };
    case 'unpublishable':
      return { status: 'not_published', reason: `unpublishable:${s.reason}:${s.key}` };
    case 'failed':
      return { status: 'failed', reason: s.code.slice(0, REASON_MAX) };
    case 'retired':
      return { status: 'not_published', reason: 'retired' };
  }
}

const isReason = (r: string): r is UnpublishableReason => (UNPUBLISHABLE_REASONS as readonly string[]).includes(r);

/** Reads the column pair back. Anything unrecognised reads as `pending`, so it is retried. */
export function decodeStatus(status: string, reason: string | null): TwgStatus {
  const r = reason ?? '';
  if (status === 'done') return { kind: 'done', key: r.startsWith('audience:') ? r.slice('audience:'.length) : '' };
  if (status === 'failed') return { kind: 'failed', code: r === '' ? 'unknown' : r };
  if (status === 'not_published') {
    if (r === 'not_connected') return { kind: 'not_connected' };
    if (r === 'retired') return { kind: 'retired' };
    const m = /^unpublishable:([a-z_]+):(.*)$/.exec(r);
    if (m !== null && m[1] !== undefined && isReason(m[1])) return { kind: 'unpublishable', reason: m[1], key: m[2] ?? '' };
  }
  return { kind: 'pending' };
}

/** The ticket's status words: `done | not_connected | unpublishable:<reason> | failed` (+ pending, retired). */
export function statusLabel(s: TwgStatus): string {
  return s.kind === 'unpublishable' ? `unpublishable:${s.reason}` : s.kind;
}

/** What the history screen shows: no fingerprints, no error detail. */
export type TwgView =
  | { readonly status: 'pending' | 'done' | 'not_connected' | 'failed' | 'retired' }
  | { readonly status: 'unpublishable'; readonly reason: UnpublishableReason };

export function viewOf(s: TwgStatus): TwgView {
  return s.kind === 'unpublishable' ? { status: 'unpublishable', reason: s.reason } : { status: s.kind };
}
