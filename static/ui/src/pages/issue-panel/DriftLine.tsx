import { t } from '../../i18n/t';
import type { PanelView } from './types';

/**
 * "Drift open on vN" (issue-panel.md, M3-04): shown beside the status badge while the current version
 * has an open drift alert. The count comes from `panel.get`'s first statement; no extra call.
 */
export function DriftLine({ view }: { view: Pick<PanelView, 'versionN' | 'driftOpen'> }) {
  if (view.versionN === null || view.driftOpen <= 0) return null;
  return (
    <span className="badge badge-warning ip-drift">
      <span className="badge-icon" aria-hidden="true" />
      {t('issuePanel.driftOpen', { version: view.versionN })}
    </span>
  );
}
