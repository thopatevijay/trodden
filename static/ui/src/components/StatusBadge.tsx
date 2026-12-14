import { t } from '../i18n/t';
import type { RunState } from '../api';

/** Status as icon + visible label + colour family (docs/design/tokens.md §4). */
export function StatusBadge({ run, current = null }: { run: RunState | null; current?: number | null }) {
  if (current !== null) return <span className="badge badge-success"><span className="badge-icon" aria-hidden="true" />{t('status.approved', { version: current })}</span>;
  if (run === null) return <span className="badge badge-neutral"><span className="badge-icon" aria-hidden="true" />{t('status.noApproved')}</span>;
  if (run === 'drafted') return <span className="badge badge-information"><span className="badge-icon" aria-hidden="true" />{t('status.draft')}</span>;
  if (run === 'failed') return <span className="badge badge-danger"><span className="badge-icon" aria-hidden="true" />{t('status.runFailed')}</span>;
  return <span className="badge badge-information"><span className="badge-icon" aria-hidden="true" />{t('status.running')}</span>;
}
