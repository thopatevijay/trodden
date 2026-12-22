import { t, type MessageKey } from '../../../i18n/t';
import type { FailureDetail, FailureReason, SeedPermission } from '../../../pages/admin/sampleApi';

/**
 * The reason line for the seed-step failures of v1.0.4 (ADR-0021 amendment 2026-12-22): a missing
 * project permission (named, with the fix), no transition into a step's status, a refused status
 * change or Team edit, and any other Jira error with its HTTP status. `null` for the reasons each
 * caller words itself (rate limit, stalled, foreign items, a bare `forbidden` or `other`).
 */

const PERMISSION_KEY: Readonly<Record<SeedPermission, MessageKey>> = {
  browse: 'admin.sample.permission.browse',
  create: 'admin.sample.permission.create',
  edit: 'admin.sample.permission.edit',
  transition: 'admin.sample.permission.transition',
  comment: 'admin.sample.permission.comment',
};

const list = (items: readonly string[]): string => new Intl.ListFormat('en', { type: 'conjunction' }).format(items);

export function stepFailureText(reason: FailureReason, detail: FailureDetail | undefined, key: string): string | null {
  const status = detail?.httpStatus;
  const permissions = detail?.permissions ?? [];
  if (reason === 'missing_permission' && permissions.length > 0) {
    return t('admin.sample.failed.reasonMissingPermission', { count: permissions.length, permissions: list(permissions.map((p) => t(PERMISSION_KEY[p]))), key });
  }
  if (reason === 'no_transition') return t('admin.sample.failed.reasonNoTransition', { key });
  if (reason === 'workflow_mismatch') return t('admin.sample.failed.reasonWorkflowMismatch', { key });
  if (status === undefined) return null;
  if (reason === 'transition_refused') return t('admin.sample.failed.reasonTransitionRefused', { status: String(status) });
  if (reason === 'edit_refused') return t('admin.sample.failed.reasonEditRefused', { status: String(status), key });
  if (reason === 'other') return t('admin.sample.failed.reasonOtherStatus', { status: String(status) });
  return null;
}
