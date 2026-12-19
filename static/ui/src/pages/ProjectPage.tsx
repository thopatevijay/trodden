import { useCallback, useEffect, useRef, useState } from 'react';
import { isNotFound, type Api, type ListWorkTypes, type WorkTypeRow } from '../api';
import { Message, NotFoundPage } from '../components/Message';
import { NOT_ENOUGH_SIGNAL, StatusBadge } from '../components/StatusBadge';
import { Badge } from '../components/Icon';
import { KillSwitchBanner } from '../components/KillSwitchBanner';
import { Skeleton } from '../components/Skeleton';
import { t } from '../i18n/t';
import { DraftReview } from './draft-review';
import { DriftBadge, DriftPartial, useDriftCounts, type DriftCounts } from '../screens/home/DriftBadge';
import { HowItWorks } from '../screens/home/HowItWorks';
import { TeamFieldSetting } from '../screens/home/TeamFieldSetting';

/** Polling interval while setting up or while a run is active (docs/design/screens/home.md). */
export const POLL_MS = 2_000;
const SLOW_MS = 2_000;
const SETUP_GIVE_UP_MS = 60_000;

type View = { kind: 'home' } | { kind: 'run'; runId: string; workType: string; issueTypeId: string; canStart: boolean; paused: boolean };

/** Title and lead; on the sample project, the "Sample data" badge and its note (home.md). */
function Header({ sample }: { sample: boolean }) {
  return (
    <>
      <div className="page-title-row">
        <h1 className="page-title">{t('home.title')}</h1>
        {sample && <Badge family="neutral" icon="clipboard">{t('common.sampleData')}</Badge>}
      </div>
      <p className={sample ? 'lead lead-with-note' : 'lead'}>{t('home.lead')}</p>
      {sample && <p className="muted sample-note">{t('common.sampleData.note')}</p>}
    </>
  );
}

/** The latest run is the one the current version was approved from; a version that links no run claims a finished draft. */
const approvedRun = (r: WorkTypeRow): boolean => r.current !== null && (r.current.runId === null ? r.run?.state === 'drafted' : r.run?.runId === r.current.runId);
/** A draft that still needs review: drafted, and not the run the current version was approved from. */
const draftPending = (r: WorkTypeRow): boolean => r.run?.state === 'drafted' && !approvedRun(r);
const hasProcedure = (r: WorkTypeRow): boolean => r.run !== null || r.current !== null;

/** A run refused for too little history (home.md "Not enough signal"): neutral, with its reason in place of an action. */
const refused = (r: WorkTypeRow): boolean => r.run?.state === 'failed' && r.run.errorCode === NOT_ENOUGH_SIGNAL;

/** The thresholds the refused run missed, as meta text (`home.signal.items` and/or `home.signal.activities`). */
function SignalReason({ row }: { row: WorkTypeRow }) {
  const s = row.run?.signal ?? null;
  if (!refused(row) || s === null) return null;
  const lines = [s.cases < 30 ? t('home.signal.items', { count: s.cases }) : null, s.cases > 0 && s.activities < 3 ? t('home.signal.activities', { count: s.activities }) : null].filter((l): l is string => l !== null);
  return <>{lines.map((l) => <span key={l} className="row-meta row-signal">{l}</span>)}</>;
}

function rowAction(row: WorkTypeRow, canStart: boolean, open: (row: WorkTypeRow, runId?: string) => void, find: (row: WorkTypeRow) => void, primary: boolean) {
  const state = row.run?.state ?? null;
  const current = row.current;
  if (current !== null && (state === null || state === 'failed' || approvedRun(row))) return <button type="button" className="button" onClick={() => open(row, current.runId ?? undefined)}>{t('home.row.open')}</button>;
  // home.md: "Find the procedure" is replaced by the visible reason (under the status), not a disabled button.
  if (refused(row)) return null;
  if (state === 'drafted') return <button type="button" className={primary ? 'button button-primary' : 'button'} onClick={() => open(row)}>{t('home.row.review')}</button>;
  if (state !== null && state !== 'failed') return <button type="button" className="button" onClick={() => open(row)}>{t('home.row.viewProgress')}</button>;
  if (!canStart) return <span className="row-meta">{t('skeleton.noAction')}</span>;
  return (
    <button type="button" className={primary ? 'button button-primary' : 'button'} aria-label={t('home.row.findAria', { workType: row.name })} onClick={() => find(row)}>
      {t('home.row.find')}
    </button>
  );
}

function WorkTypeList({ rows, canStart, open, find, drift }: { rows: WorkTypeRow[]; canStart: boolean; open: (r: WorkTypeRow, runId?: string) => void; find: (r: WorkTypeRow) => void; drift: DriftCounts }) {
  const withRun = rows.filter(hasProcedure);
  const without = rows.filter((r) => !hasProcedure(r));
  const group = (title: string, list: WorkTypeRow[], firstPrimary: boolean) =>
    list.length === 0 ? null : (
      <section aria-label={title}>
        <h2 className="group-title">{title}</h2>
        <div className="row-header" aria-hidden="true">
          <span>{t('home.col.workType')}</span>
          <span>{t('home.col.status')}</span>
          <span>{t('home.col.drift')}</span>
          <span>{t('home.col.action')}</span>
        </div>
        <ul className="rows">
          {list.map((row, i) => (
            <li key={row.id} className="row">
              <span className="row-name">{row.name}</span>
              <span className="row-status"><StatusBadge run={row.run?.state ?? null} current={row.current?.n ?? null} errorCode={row.run?.errorCode ?? null} /><SignalReason row={row} /></span>
              <span className="row-drift"><DriftBadge counts={drift} issueTypeId={row.id} hasProcedure={hasProcedure(row)} {...(row.current !== null ? { onOpen: () => open(row, row.current?.runId ?? undefined) } : {})} /></span>
              {/* A refused run has no action: no empty cell, so no gap under the reason at 375 px. */}
              {!refused(row) && <span>{rowAction(row, canStart, open, find, firstPrimary && i === list.findIndex((r) => !hasProcedure(r) || draftPending(r)))}</span>}
            </li>
          ))}
        </ul>
      </section>
    );
  return (
    <>
      {withRun.length === 0 && <Message tone="neutral" title={t('home.empty.title')} body={canStart ? t('skeleton.empty.body') : t('home.empty.bodyNoAdmin')} />}
      {group(t('home.group.procedures'), withRun, withRun.some(draftPending))}
      {group(t('home.group.noProcedure'), without, !withRun.some(draftPending) && canStart)}
    </>
  );
}

/** Automatic retries of the page's first load only; polling and Try again make one attempt. */
export const FIRST_LOAD_RETRIES = 1;

function useWorkTypes(api: Api) {
  const [data, setData] = useState<ListWorkTypes | 'loading' | 'failed'>('loading');
  const [slow, setSlow] = useState(false);
  const started = useRef(Date.now());
  // The first load after a deploy can hit a Forge cold start and fail (10.5 s, then 0.46 s on Try
  // again, BL-01 7762689164), so the page's first load retries once before showing the error.
  const load = useCallback(
    function attempt(retries = 0): void {
      api.listWorkTypes().then(setData, () => (retries > 0 ? attempt(retries - 1) : setData('failed')));
    },
    [api],
  );
  useEffect(() => {
    load(FIRST_LOAD_RETRIES);
    const slowTimer = setTimeout(() => setSlow(true), SLOW_MS);
    return () => clearTimeout(slowTimer);
  }, [load]);
  const polling = data !== 'loading' && data !== 'failed' && !isNotFound(data) && (data.state === 'setting_up' || (data.state === 'ready' && data.workTypes.some((w) => w.run !== null && w.run.state !== 'drafted' && w.run.state !== 'failed')));
  useEffect(() => {
    if (!polling) return undefined;
    const timer = setTimeout(() => load(), POLL_MS);
    return () => clearTimeout(timer);
  }, [polling, data, load]);
  const retry = () => {
    started.current = Date.now();
    setData('loading');
    load();
  };
  return { data, slow, retry, setupTooLong: Date.now() - started.current > SETUP_GIVE_UP_MS };
}

const isActive = (w: WorkTypeRow): boolean => w.run !== null && w.run.state !== 'drafted' && w.run.state !== 'failed';

/** "Draft ready for …" when a run the page was polling finishes (a live region for run progress, WCAG 4.1.3). */
function useDraftedLive(data: ListWorkTypes | 'loading' | 'failed'): string {
  const active = useRef(new Set<string>());
  const [live, setLive] = useState('');
  useEffect(() => {
    if (data === 'loading' || data === 'failed' || isNotFound(data) || data.state !== 'ready') return;
    const done = data.workTypes.filter((w) => w.run?.state === 'drafted' && active.current.has(w.run.runId));
    if (done.length > 0) setLive(done.map((w) => t('home.live.drafted', { workType: w.name })).join(' '));
    active.current = new Set(data.workTypes.filter(isActive).map((w) => w.run?.runId ?? ''));
  }, [data]);
  return live;
}

function Home({ api, onOpen }: { api: Api; onOpen: (v: View) => void }) {
  const { data, slow, retry, setupTooLong } = useWorkTypes(api);
  const live = useDraftedLive(data);
  const canStart = data !== 'loading' && data !== 'failed' && !isNotFound(data) && data.state === 'ready' && data.canStart;
  const paused = data !== 'loading' && data !== 'failed' && !isNotFound(data) && data.state === 'ready' && data.killSwitch === true;
  const [startError, setStartError] = useState(false);
  const [drift, retryDrift] = useDriftCounts(api);
  if (data !== 'loading' && data !== 'failed' && isNotFound(data)) return <NotFoundPage />;
  const find = (row: WorkTypeRow) => {
    setStartError(false);
    api.startDiscovery(row.id).then(
      (res) => (!isNotFound(res) && res.state === 'started' ? onOpen({ kind: 'run', runId: res.runId, workType: row.name, issueTypeId: row.id, canStart, paused }) : setStartError(true)),
      () => setStartError(true),
    );
  };
  const open = (row: WorkTypeRow, runId = row.run?.runId) => runId !== undefined && onOpen({ kind: 'run', runId, workType: row.name, issueTypeId: row.id, canStart, paused });
  let body;
  if (data === 'loading') {
    body = (
      <div aria-busy="true">
        <Skeleton shape="row" lines={[100, 100, 100]} />
        {slow && <p className="muted" role="status">{t('common.loading.slow')}</p>}
      </div>
    );
  } else if (data === 'failed' || data.state === 'error' || (data.state === 'setting_up' && setupTooLong)) {
    const setup = data !== 'failed' && data.state === 'setting_up';
    body = setup ? (
      <Message tone="danger" title={t('home.setupSlow.title')} action={{ label: t('common.reload'), onClick: retry }} />
    ) : (
      <Message tone="danger" title={t('home.error.title')} body={t('home.error.body')} action={{ label: t('common.retry'), onClick: retry }} />
    );
  } else if (data.state === 'setting_up') {
    body = <Message tone="information" title={t('common.settingUp')} body={t('common.settingUp.body')} />;
  } else {
    body = (
      <>
        {startError && <Message tone="danger" title={t('draft.run.failedTitle')} body={t('draft.run.reason.unknown')} />}
        {drift.kind === 'failed' && <DriftPartial retry={retryDrift} />}
        <WorkTypeList rows={data.workTypes} canStart={data.canStart} open={open} find={find} drift={drift} />
        {api.teamField !== undefined && <TeamFieldSetting api={api.teamField} />}
      </>
    );
  }
  return (
    <>
      {/* Full iframe width, outside the page's max-width column (the @atlaskit/banner pattern). */}
      <KillSwitchBanner on={paused} />
    <main className="page">
      <Header sample={data !== 'loading' && data !== 'failed' && !isNotFound(data) && data.state === 'ready' && data.isSample === true} />
      <p className="visually-hidden" aria-live="polite">{live}</p>
      <div className="layout">
        <div>{body}</div>
        <HowItWorks />
      </div>
    </main>
    </>
  );
}

/** The project page (docs/design/screens/home.md), routing to the draft review (draft-review.md). */
export function ProjectPage({ api }: { api: Api }) {
  const [view, setView] = useState<View>({ kind: 'home' });
  if (view.kind === 'run') {
    return (
      <DraftReview
        key={view.runId}
        api={api}
        runId={view.runId}
        workType={view.workType}
        issueTypeId={view.issueTypeId}
        canStart={view.canStart}
        onBack={() => setView({ kind: 'home' })}
        onRestart={(runId) => setView({ ...view, runId })}
        paused={view.paused}
      />
    );
  }
  return <Home api={api} onOpen={setView} />;
}
