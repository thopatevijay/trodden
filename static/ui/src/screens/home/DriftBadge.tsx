import { useEffect, useState } from 'react';
import { isNotFound, type Api } from '../../api';
import { t } from '../../i18n/t';

/**
 * The home drift badge (home.md, M3-04): open drift alerts per work type of the context project, from
 * `drift.badge` (one call per page load; the server checks BROWSE across projects in one bulk call).
 * `failed` shows "Unknown" in each drift cell; statuses and actions keep working (home.md, Partial).
 */
export type DriftCounts = { kind: 'loading' } | { kind: 'failed' } | { kind: 'ready'; byIssueType: ReadonlyMap<string, number> };

export function useDriftCounts(api: Api): [DriftCounts, () => void] {
  const [counts, setCounts] = useState<DriftCounts>({ kind: 'loading' });
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (api.driftBadge === undefined) return;
    api.driftBadge().then(
      (r) => {
        if (isNotFound(r)) return setCounts({ kind: 'ready', byIssueType: new Map() });
        const here = r.procedures.filter((p) => p.projectId === r.projectId && p.open > 0);
        setCounts({ kind: 'ready', byIssueType: new Map(here.map((p) => [p.issueTypeId, p.open])) });
      },
      () => setCounts({ kind: 'failed' }),
    );
  }, [api, attempt]);
  return [counts, () => (setCounts({ kind: 'loading' }), setAttempt((n) => n + 1))];
}

/** home.md, Partial: drift counts failed; statuses and actions still work. */
export function DriftPartial({ retry }: { retry: () => void }) {
  return (
    <div className="message message-warning drift-partial" role="status">
      <p><span className="status-icon status-icon-unknown" aria-hidden="true" />{t('home.partial.title')}</p>
      <p className="actions"><button type="button" className="button" onClick={retry}>{t('common.retry')}</button></p>
    </div>
  );
}

/** "Drift: 1 open alert" for a work type with open alerts; nothing otherwise, or for a work type with no procedure. */
export function DriftBadge({ counts, issueTypeId, hasProcedure = true }: { counts: DriftCounts; issueTypeId: string; hasProcedure?: boolean }) {
  if (!hasProcedure) return null;
  if (counts.kind === 'failed') {
    return (
      <span className="badge badge-neutral">
        <span className="badge-icon badge-icon-unknown" aria-hidden="true">?</span>
        {t('home.partial.drift')}
      </span>
    );
  }
  const open = counts.kind === 'ready' ? (counts.byIssueType.get(issueTypeId) ?? 0) : 0;
  if (open === 0) return null;
  return (
    <span className="badge badge-warning drift-badge">
      <span className="badge-icon" aria-hidden="true" />
      {t('status.driftOpen', { count: open })}
    </span>
  );
}
