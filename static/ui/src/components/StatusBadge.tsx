import { t } from '../i18n/t';
import type { RunState } from '../api';
import { Badge } from './Icon';

/** Status as icon + visible label + colour family (docs/design/tokens.md §4). */
export function StatusBadge({ run, current = null }: { run: RunState | null; current?: number | null }) {
  if (current !== null) return <Badge family="success" icon="check-circle">{t('status.approved', { version: current })}</Badge>;
  if (run === null) return <Badge family="neutral" icon="cross-circle">{t('status.noApproved')}</Badge>;
  if (run === 'drafted') return <Badge family="information" icon="edit">{t('status.draft')}</Badge>;
  if (run === 'failed') return <Badge family="danger" icon="error">{t('status.runFailed')}</Badge>;
  return <Badge family="information" icon="refresh">{t('status.running')}</Badge>;
}
