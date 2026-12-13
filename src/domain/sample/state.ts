/**
 * What the admin page shows for a sample (docs/design/screens/admin.md): the stored state plus a
 * stall check. A run that stopped heartbeating (a redeploy killed it, or a consumer crashed) is
 * shown as failed and resumable, never as seeding forever.
 */

export type StoredState = 'schema' | 'seeding' | 'ready' | 'failed' | 'removing' | 'removed';
export type FailureReason = 'rate_limited' | 'forbidden' | 'stalled' | 'foreign_items' | 'other';

/** Longer than a seed round (2 min) plus the longest requeue delay we use (2 min). */
export const STALL_MS = 5 * 60_000;

export interface StoredSample {
  readonly state: StoredState;
  readonly updatedAt: number;
  readonly errorCode: string | null;
}

export type ViewState = { readonly state: 'seeding' | 'ready' | 'removing' | 'removed' } | { readonly state: 'failed'; readonly reason: FailureReason; readonly during: 'seeding' | 'removing' };

const REASONS: readonly FailureReason[] = ['rate_limited', 'forbidden', 'stalled', 'foreign_items'];

/** Maps an error code (an `AdminError` code, `timeout`, …) to the reason the page explains. */
export function reasonOf(code: string | null): FailureReason {
  return REASONS.find((r) => r === code) ?? 'other';
}

export function isStalled(s: StoredSample, now: number): boolean {
  return (s.state === 'schema' || s.state === 'seeding' || s.state === 'removing') && now - s.updatedAt > STALL_MS;
}

export function viewOf(s: StoredSample, now: number): ViewState {
  if (isStalled(s, now)) return { state: 'failed', reason: 'stalled', during: s.state === 'removing' ? 'removing' : 'seeding' };
  if (s.state === 'schema') return { state: 'seeding' };
  if (s.state === 'failed') {
    const removing = s.errorCode === 'foreign_items' || (s.errorCode ?? '').startsWith('remove:');
    return { state: 'failed', reason: reasonOf((s.errorCode ?? '').replace(/^remove:/, '')), during: removing ? 'removing' : 'seeding' };
  }
  return { state: s.state };
}
