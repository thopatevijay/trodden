import { t } from '../i18n/t';
import type { RunState } from '../api';
import { Badge } from './Icon';

/** The run error code of a refusal for too little history: not a failure, so a neutral badge (tokens.md §4, home.md). */
export const NOT_ENOUGH_SIGNAL = 'NOT_ENOUGH_SIGNAL';

/** Status as icon + visible label + colour family (docs/design/tokens.md §4). */
export function StatusBadge({ run, current = null, errorCode = null }: { run: RunState | null; current?: number | null; errorCode?: string | null }) {
  if (current !== null) return <Badge family="success" icon="check-circle">{t('status.approved', { version: current })}</Badge>;
  if (run === null) return <Badge family="neutral" icon="cross-circle">{t('status.noApproved')}</Badge>;
  if (run === 'drafted') return <Badge family="information" icon="edit">{t('status.draft')}</Badge>;
  if (run === 'failed' && errorCode === NOT_ENOUGH_SIGNAL) return <Badge family="neutral" icon="chart-bar">{t('status.notEnoughSignal')}</Badge>;
  if (run === 'failed') return <Badge family="danger" icon="error">{t('status.runFailed')}</Badge>;
  return <Badge family="information" icon="refresh">{t('status.running')}</Badge>;
}
