import { useEffect, useState } from 'react';
import { isNotFound, type Api } from '../../api';
import { t, type MessageKey } from '../../i18n/t';
import { TwgChip, TwgStatus, type RetryTwg } from '../../screens/procedure/history/TwgStatus';
import { actorText } from './dialog';
import { Badge } from '../../components/Icon';
import { KillSwitchBanner } from '../../components/KillSwitchBanner';
import { Message, Notice } from '../../components/Message';
import { Skeleton } from '../../components/Skeleton';
import { AcceptedChanges } from './Accepted';
import type { DiffKind, DiffView, SideView, TwgView, VersionsView } from './procedureTypes';

/**
 * Version history (docs/design/screens/history.md, the M2-08 part): every approved version, newest
 * first, with its approver as a role (names only with "Show names"), the date in the viewer's time
 * zone and its case count; and the diff between two versions. The current version carries its
 * Teamwork Graph status, with Retry for the owner or a project admin (M3-06). Agent reads: M3-05.
 */
const KIND: Readonly<Record<DiffKind, MessageKey>> = {
  added: 'diff.added',
  removed: 'diff.removed',
  reworded: 'diff.reworded',
  rule: 'diff.rule',
  support: 'diff.support',
  team: 'diff.team',
  reordered: 'diff.reordered',
};

function Side({ s, kind }: { s: SideView | null; kind: DiffKind }) {
  if (s === null) return <>—</>;
  if (kind === 'rule') return <>{s.rule === null ? '—' : s.rule === 'owner-decides' ? t('diff.ownerDecides') : s.rule}</>;
  if (kind === 'team') return <>{s.team ?? t('path.teamUnknown')}</>;
  if (kind === 'reordered') return <>{s.position}</>;
  return (
    <>
      <span dir="auto">{s.label}</span> <span className="nowrap">{t('evidence.badge', { n: s.n, total: s.N })}</span>
    </>
  );
}

/** Diff rows as a table; at 375 each row stacks, with its before and after labelled. */
export function DiffRows({ rows, from, to }: { rows: readonly DiffView[]; from: number; to: number }) {
  return (
    <table className="diff">
      <thead>
        <tr>
          <th scope="col">{t('diff.col.change')}</th>
          <th scope="col">{t('diff.col.step')}</th>
          <th scope="col">{t('diff.col.before', { from })}</th>
          <th scope="col">{t('diff.col.after', { to })}</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((r) => (
          <tr key={`${r.kind}:${r.key}`}>
            <td data-label={t('diff.col.change')}><span className={`diff-kind diff-kind-${r.kind}`}>{t(KIND[r.kind])}</span></td>
            <td data-label={t('diff.col.step')} dir="auto">{r.step}</td>
            <td data-label={t('diff.col.before', { from })}><Side s={r.before} kind={r.kind} /></td>
            <td data-label={t('diff.col.after', { to })}><Side s={r.after} kind={r.kind} /></td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

type Load = { kind: 'loading' } | { kind: 'error' } | { kind: 'ok'; data: VersionsView };

function useVersions(api: Api, procedureId: string, compare: { from: number; to: number } | null) {
  const [load, setLoad] = useState<Load>({ kind: 'loading' });
  const [tick, setTick] = useState(0);
  useEffect(() => {
    let live = true;
    api.versions(procedureId, compare ?? undefined).then(
      (r) => live && setLoad(isNotFound(r) ? { kind: 'error' } : { kind: 'ok', data: r }),
      () => live && setLoad({ kind: 'error' }),
    );
    return () => {
      live = false;
    };
  }, [api, procedureId, compare, tick]);
  return { load, retry: () => (setLoad({ kind: 'loading' }), setTick((n) => n + 1)) };
}

function Detail({ data, timeZone, locale, onCompare, onRetry }: { data: VersionsView; timeZone?: string; locale: string; onCompare: (c: { from: number; to: number }) => void; onRetry?: RetryTwg }) {
  const to = data.diff?.to ?? data.versions[0]?.n ?? 1;
  const v = data.versions.find((x) => x.n === to);
  if (v === undefined) return null;
  const opts = timeZone === undefined ? {} : { timeZone };
  const date = new Intl.DateTimeFormat(locale, { dateStyle: 'medium', ...opts }).format(v.approvedAt);
  const time = new Intl.DateTimeFormat(locale, { timeStyle: 'short', ...opts }).format(v.approvedAt);
  const older = data.versions.filter((x) => to > x.n);
  return (
    <section className="history-detail" aria-labelledby="history-detail-title">
      <h2 id="history-detail-title">{t('history.version.label', { version: v.n })}</h2>
      <p>{t('history.detail.approved', { role: actorText(v.approver), date, time })}</p>
      <p>{t('history.detail.fromCases', { count: v.fromCases })}</p>
      {v.twg != null && <TwgStatus key={`${v.n}:${v.twg.status}`} twg={v.twg} canRetry={data.canRetry === true} {...(onRetry === undefined ? {} : { onRetry })} />}
      {data.diff === null ? (
        <p className="muted">{t('history.onlyV1')}</p>
      ) : (
        <>
          <div className="history-diff-head">
            <h3>{t('history.diff.title', { from: data.diff.from })}</h3>
            <label className="compare">
              <span>{t('history.diff.compare')}</span>
              <select value={data.diff.from} onChange={(e) => onCompare({ from: Number(e.target.value), to })}>
                {older.map((x) => (
                  <option key={x.n} value={x.n}>{t('history.version.label', { version: x.n })}</option>
                ))}
              </select>
              <span>{t('history.diff.with', { to })}</span>
            </label>
          </div>
          {data.diff.rows.length === 0 && (data.diff.accepted ?? []).length === 0 && <p className="muted">{t('history.diff.none')}</p>}
          {data.diff.rows.length > 0 && <DiffRows rows={data.diff.rows} from={data.diff.from} to={data.diff.to} />}
          <AcceptedChanges rows={data.diff.accepted ?? []} />
        </>
      )}
    </section>
  );
}

export function VersionHistory({ api, procedureId, workType, retired, canReview = false, onBack, onHome, timeZone, locale = navigator.language, paused = false }: { api: Api; procedureId: string; workType: string; retired: boolean; canReview?: boolean; onBack: () => void; onHome?: () => void; timeZone?: string; locale?: string; paused?: boolean }) {
  const [compare, setCompare] = useState<{ from: number; to: number } | null>(null);
  const { load, retry } = useVersions(api, procedureId, compare);
  // After Retry, the current version shows the status the server answered until the next load.
  const [twgNow, setTwgNow] = useState<TwgView | null>(null);
  useEffect(() => setTwgNow(null), [load]);
  const twgRetry = api.twgRetry?.bind(api);
  const retryTwg =
    twgRetry === undefined
      ? undefined
      : () =>
          twgRetry(procedureId).then((r): TwgView | null => {
            const next = isNotFound(r) ? null : r.twg;
            if (next !== null) setTwgNow(next);
            return next;
          });
  let body;
  if (load.kind === 'loading') {
    body = (
      <div aria-busy="true">
        <p className="muted" role="status">{t('history.loading')}</p>
        {/* Mirrors the loaded two columns: the version list, then the detail. */}
        <div className="history-layout history-skeleton">
          <Skeleton shape="row" lines={[100, 100, 100]} />
          <Skeleton shape="line" lines={[40, 100, 70, 100, 55]} />
        </div>
      </div>
    );
  } else if (load.kind === 'error') {
    body = (
      <Message tone="danger" className="history-block" title={t('history.error.title')} body={t('history.error.body')} action={{ label: t('common.retry'), onClick: retry }} />
    );
  } else if (load.data.versions.length === 0) {
    body = (
      <Message tone="neutral" className="message-empty history-block" title={t('history.empty.title')} body={t('history.empty.body')} {...(canReview ? { action: { label: t('history.empty.action'), onClick: onBack } } : {})} />
    );
  } else {
    const data: VersionsView = twgNow === null ? load.data : { ...load.data, versions: load.data.versions.map((v) => (v.twg == null ? v : { ...v, twg: twgNow })) };
    const selected = load.data.diff?.to ?? load.data.versions[0]?.n;
    const select = (n: number): void => {
      const prev = load.data.versions.find((x) => n > x.n);
      setCompare(prev === undefined ? null : { from: prev.n, to: n });
    };
    body = (
      <div className="history-layout">
        <nav aria-labelledby="history-versions">
          <h2 id="history-versions" className="section-title">{t('history.versions')}</h2>
          <ol className="history-list">
            {data.versions.map((v) => (
              <li key={v.n}>
                <button type="button" className={`history-item${v.n === selected ? ' history-item-selected' : ''}`} aria-current={v.n === selected ? 'true' : undefined} onClick={() => select(v.n)}>
                  {/* The spaces between parts keep the button's name readable ("v2 Current Approved by …"). */}
                  <span className="history-pill">{t('history.version.label', { version: v.n })}{v.current && <>{' '}<Badge family="success" icon="check-circle">{t('history.current')}</Badge></>}</span>{' '}
                  <span>{t('history.version.approver', { role: actorText(v.approver) })}</span>{' '}
                  <span className="muted">{t('history.version.fromCases', { count: v.fromCases })}</span>
                  {v.twg != null && <TwgChip twg={v.twg} short />}
                </button>
              </li>
            ))}
          </ol>
        </nav>
        <Detail data={data} locale={locale} onCompare={setCompare} {...(timeZone === undefined ? {} : { timeZone })} {...(retryTwg === undefined ? {} : { onRetry: retryTwg })} />
      </div>
    );
  }
  return (
    <>
      {/* Full iframe width, outside the page's max-width column (the @atlaskit/banner pattern). */}
      <KillSwitchBanner on={paused} />
    <main className="page history">
      <nav className="breadcrumbs" aria-label={t('history.breadcrumb')}>
        <ol>
          {onHome !== undefined && <li><button type="button" className="link-button" onClick={onHome}>{t('draft.breadcrumb.home')}</button></li>}
          <li><button type="button" className="link-button" onClick={onBack} dir="auto">{workType}</button></li>
          <li aria-current="page">{t('history.breadcrumb')}</li>
        </ol>
      </nav>
      <nav className="back back-compact" aria-label={t('history.breadcrumb')}>
        <button type="button" className="link-button" onClick={onBack} dir="auto">{workType}</button>
      </nav>
      <h1 className="page-title">{t('history.title')}</h1>
      {retired && <Notice tone="information" className="history-block"><p>{t('history.retired')}</p></Notice>}
      {body}
    </main>
    </>
  );
}
