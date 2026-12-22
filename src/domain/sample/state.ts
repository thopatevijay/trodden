/**
 * What the admin page shows for a sample (docs/design/screens/admin.md): the stored state plus a
 * stall check. A run that stopped heartbeating (a redeploy killed it, or a consumer crashed) is
 * shown as failed and resumable, never as seeding forever.
 */

import { isSeedPermission, type SeedPermission } from './permissions';

export type StoredState = 'schema' | 'seeding' | 'ready' | 'failed' | 'removing' | 'removed';
/**
 * Why a run stopped. `missing_permission`, `no_transition`, `workflow_mismatch`, `transition_refused` and `edit_refused`
 * name the seed-step failures of ADR-0021's 2026-12-22 amendment.
 */
export type FailureReason = 'rate_limited' | 'forbidden' | 'stalled' | 'foreign_items' | 'missing_permission' | 'no_transition' | 'workflow_mismatch' | 'transition_refused' | 'edit_refused' | 'other';

/** What the page can add to a reason: Jira's HTTP status, or the permissions the app is missing. */
export interface FailureDetail {
  readonly httpStatus?: number;
  readonly permissions?: readonly SeedPermission[];
}

/** Longer than a seed round (2 min) plus the longest requeue delay we use (2 min). */
export const STALL_MS = 5 * 60_000;

export interface StoredSample {
  readonly state: StoredState;
  readonly updatedAt: number;
  readonly errorCode: string | null;
}

export type ViewState =
  | { readonly state: 'seeding' | 'ready' | 'removing' | 'removed' }
  | { readonly state: 'failed'; readonly reason: FailureReason; readonly during: 'seeding' | 'removing'; readonly detail?: FailureDetail };

const REASONS: readonly FailureReason[] = ['rate_limited', 'forbidden', 'stalled', 'foreign_items', 'no_transition', 'workflow_mismatch', 'transition_refused', 'edit_refused'];
const HTTP_STATUS = /^[1-5][0-9]{2}$/;

export interface Failure {
  readonly reason: FailureReason;
  readonly detail?: FailureDetail;
}

/**
 * Parses a stored error code: an `AdminError` code, `timeout`, …, optionally with a detail after a
 * colon: an HTTP status (`transition_refused:400`, `jira_error:503`) or the missing permissions
 * (`forbidden:transition,comment`). The code is our own, but it is parsed strictly all the same.
 */
export function failureOf(code: string | null): Failure {
  const [head = '', tail] = (code ?? '').split(':', 2);
  if (head === 'forbidden' && tail !== undefined) {
    const permissions = tail.split(',').filter(isSeedPermission);
    return permissions.length > 0 ? { reason: 'missing_permission', detail: { permissions } } : { reason: 'forbidden' };
  }
  const reason = REASONS.find((r) => r === head) ?? 'other';
  return tail !== undefined && HTTP_STATUS.test(tail) ? { reason, detail: { httpStatus: Number(tail) } } : { reason };
}

/** Maps an error code to the reason the page explains. */
export function reasonOf(code: string | null): FailureReason {
  return failureOf(code).reason;
}

export function isStalled(s: StoredSample, now: number): boolean {
  return (s.state === 'schema' || s.state === 'seeding' || s.state === 'removing') && now - s.updatedAt > STALL_MS;
}

export function viewOf(s: StoredSample, now: number): ViewState {
  if (isStalled(s, now)) return { state: 'failed', reason: 'stalled', during: s.state === 'removing' ? 'removing' : 'seeding' };
  if (s.state === 'schema') return { state: 'seeding' };
  if (s.state === 'failed') {
    const removing = s.errorCode === 'foreign_items' || (s.errorCode ?? '').startsWith('remove:');
    const f = failureOf((s.errorCode ?? '').replace(/^remove:/, ''));
    return { state: 'failed', reason: f.reason, during: removing ? 'removing' : 'seeding', ...(f.detail === undefined ? {} : { detail: f.detail }) };
  }
  return { state: s.state };
}
