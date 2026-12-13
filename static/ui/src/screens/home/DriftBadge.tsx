import { useEffect, useState } from 'react';
import { isNotFound, type Api } from '../../api';
import { t } from '../../i18n/t';

/**
 * The home drift badge (home.md, M3-04): open drift alerts per work type of the context project, from
 * `drift.badge` (one call per page load; the server checks BROWSE across projects in one bulk call).
 * `failed` shows "Unknown" in each drift cell; statuses and actions keep working (home.md, Partial).
 */
export type DriftCounts = { kind: 'loading' } | { kind: 'failed' } | { kind: 'ready'; byIssueType: ReadonlyMap<string, number> };

export function useDriftCounts(api: Api): DriftCounts {
  const [counts, setCounts] = useState<DriftCounts>({ kind: 'loading' });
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
  }, [api]);
  return counts;
}

/** "Drift: 1 open alert" for a work type with open alerts; nothing otherwise. */
export function DriftBadge({ counts, issueTypeId }: { counts: DriftCounts; issueTypeId: string }) {
  if (counts.kind === 'failed') return <span className="badge badge-neutral">{t('home.partial.drift')}</span>;
  const open = counts.kind === 'ready' ? (counts.byIssueType.get(issueTypeId) ?? 0) : 0;
  if (open === 0) return null;
  return (
    <span className="badge badge-warning drift-badge">
      <span className="badge-icon" aria-hidden="true" />
      {t('status.driftOpen', { count: open })}
    </span>
  );
}
