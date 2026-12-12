import { useCallback, useEffect, useRef, useState } from 'react';
import { isNotFound, type Api, type GetRun, type ListWorkTypes, type WorkTypeRow } from '../api';
import { DraftList } from '../components/DraftList';
import { RunProgress } from '../components/RunProgress';
import { StatusBadge } from '../components/StatusBadge';
import { t } from '../i18n/t';

/** Polling interval while setting up or while a run is active (docs/design/screens/home.md). */
export const POLL_MS = 2_000;
const SLOW_MS = 2_000;
const SETUP_GIVE_UP_MS = 60_000;

type View = { kind: 'home' } | { kind: 'run'; runId: string; workType: string; issueTypeId: string; canStart: boolean };

function Header() {
  return (
    <>
      <h1 className="page-title">{t('home.title')}</h1>
      <p className="lead">{t('home.lead')}</p>
    </>
  );
}

interface Action {
  readonly label: string;
  readonly onClick: () => void;
}

function Message({ tone, title, body, meta, action, secondary }: { tone: 'neutral' | 'danger' | 'information'; title: string; body?: string; meta?: string; action?: Action; secondary?: Action }) {
  return (
    <div className={`message message-${tone}`}>
      <h2>{title}</h2>
      {body !== undefined && <p>{body}</p>}
      {meta !== undefined && <p className="muted">{meta}</p>}
      {(action !== undefined || secondary !== undefined) && (
        <p className="actions">
          {action !== undefined && <button type="button" className="button button-primary" onClick={action.onClick}>{action.label}</button>}
          {secondary !== undefined && <button type="button" className="button" onClick={secondary.onClick}>{secondary.label}</button>}
        </p>
      )}
    </div>
  );
}

function NotFoundPage() {
  return (
    <main className="page">
      <Message tone="neutral" title={t('common.notFound.title')} body={t('common.notFound.body')} />
    </main>
  );
}

function rowAction(row: WorkTypeRow, canStart: boolean, open: (row: WorkTypeRow) => void, find: (row: WorkTypeRow) => void, primary: boolean) {
  const state = row.run?.state ?? null;
  if (state === 'drafted') return <button type="button" className={primary ? 'button button-primary' : 'button'} onClick={() => open(row)}>{t('home.row.review')}</button>;
  if (state !== null && state !== 'failed') return <button type="button" className="button" onClick={() => open(row)}>{t('home.row.viewProgress')}</button>;
  if (!canStart) return <span className="row-meta">{t('skeleton.noAction')}</span>;
  return (
    <button type="button" className={primary ? 'button button-primary' : 'button'} aria-label={t('home.row.findAria', { workType: row.name })} onClick={() => find(row)}>
      {t('home.row.find')}
    </button>
  );
}

function WorkTypeList({ rows, canStart, open, find }: { rows: WorkTypeRow[]; canStart: boolean; open: (r: WorkTypeRow) => void; find: (r: WorkTypeRow) => void }) {
  const withRun = rows.filter((r) => r.run !== null);
  const without = rows.filter((r) => r.run === null);
  const group = (title: string, list: WorkTypeRow[], firstPrimary: boolean) =>
    list.length === 0 ? null : (
      <section aria-label={title}>
        <h2 className="group-title">{title}</h2>
        <div className="row-header" aria-hidden="true">
          <span>{t('home.col.workType')}</span>
          <span>{t('home.col.status')}</span>
          <span>{t('home.col.action')}</span>
        </div>
        <ul className="rows">
          {list.map((row, i) => (
            <li key={row.id} className="row">
              <span className="row-name">{row.name}</span>
              <span><StatusBadge run={row.run?.state ?? null} /></span>
              <span>{rowAction(row, canStart, open, find, firstPrimary && i === list.findIndex((r) => r.run === null || r.run.state === 'drafted'))}</span>
            </li>
          ))}
        </ul>
      </section>
    );
  return (
    <>
      {withRun.length === 0 && <Message tone="neutral" title={t('home.empty.title')} body={canStart ? t('skeleton.empty.body') : t('home.empty.bodyNoAdmin')} />}
      {group(t('home.group.procedures'), withRun, withRun.some((r) => r.run?.state === 'drafted'))}
      {group(t('home.group.noProcedure'), without, !withRun.some((r) => r.run?.state === 'drafted') && canStart)}
    </>
  );
}

function useWorkTypes(api: Api) {
  const [data, setData] = useState<ListWorkTypes | 'loading' | 'failed'>('loading');
  const [slow, setSlow] = useState(false);
  const started = useRef(Date.now());
  const load = useCallback(() => {
    api.listWorkTypes().then(setData, () => setData('failed'));
  }, [api]);
  useEffect(() => {
    load();
    const slowTimer = setTimeout(() => setSlow(true), SLOW_MS);
    return () => clearTimeout(slowTimer);
  }, [load]);
  const polling = data !== 'loading' && data !== 'failed' && !isNotFound(data) && (data.state === 'setting_up' || (data.state === 'ready' && data.workTypes.some((w) => w.run !== null && w.run.state !== 'drafted' && w.run.state !== 'failed')));
  useEffect(() => {
    if (!polling) return undefined;
    const timer = setTimeout(load, POLL_MS);
    return () => clearTimeout(timer);
  }, [polling, data, load]);
  const retry = () => {
    started.current = Date.now();
    setData('loading');
    load();
  };
  return { data, slow, retry, setupTooLong: Date.now() - started.current > SETUP_GIVE_UP_MS };
}

function Home({ api, onOpen }: { api: Api; onOpen: (v: View) => void }) {
  const { data, slow, retry, setupTooLong } = useWorkTypes(api);
  const canStart = data !== 'loading' && data !== 'failed' && !isNotFound(data) && data.state === 'ready' && data.canStart;
  const [startError, setStartError] = useState(false);
  if (data !== 'loading' && data !== 'failed' && isNotFound(data)) return <NotFoundPage />;
  const find = (row: WorkTypeRow) => {
    setStartError(false);
    api.startDiscovery(row.id).then(
      (res) => (!isNotFound(res) && res.state === 'started' ? onOpen({ kind: 'run', runId: res.runId, workType: row.name, issueTypeId: row.id, canStart }) : setStartError(true)),
      () => setStartError(true),
    );
  };
  const open = (row: WorkTypeRow) => row.run !== null && onOpen({ kind: 'run', runId: row.run.runId, workType: row.name, issueTypeId: row.id, canStart });
  let body;
  if (data === 'loading') {
    body = (
      <div aria-busy="true">
        <div className="skeleton" /><div className="skeleton" /><div className="skeleton" />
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
        <WorkTypeList rows={data.workTypes} canStart={data.canStart} open={open} find={find} />
      </>
    );
  }
  return (
    <main className="page">
      <Header />
      <div className="layout">
        <div>{body}</div>
        <aside className="rail" aria-labelledby="how">
          <h2 id="how">{t('home.how.title')}</h2>
          <ol>
            <li>{t('home.how.1')}</li>
            <li>{t('home.how.2')}</li>
            <li>{t('home.how.3')}</li>
          </ol>
        </aside>
      </div>
    </main>
  );
}

function failureReason(code: string | null): string {
  if (code === 'JIRA_RATE_LIMITED' || code === 'JIRA_ERROR' || code === 'rate_limited' || code === 'jira_error') return t('draft.run.reason.jira');
  if (code === 'JIRA_TIMEOUT') return t('draft.run.reason.timeout');
  if (code === 'NOT_ENOUGH_SIGNAL' || code === 'NO_DOMINANT_PATH' || code === 'no_resolved_items') return t('draft.run.reason.signal');
  return t('draft.run.reason.unknown');
}

function RunView({ api, runId, workType, issueTypeId, canStart, onBack, onRestart }: { api: Api; runId: string; workType: string; issueTypeId: string; canStart: boolean; onBack: () => void; onRestart: (runId: string) => void }) {
  const [run, setRun] = useState<GetRun | 'loading' | 'failed'>('loading');
  const load = useCallback(() => {
    // Poll the light status; read the draft once, when the run is drafted (M2-03).
    api
      .status(runId)
      .then((st) => (isNotFound(st) || st.state !== 'drafted' ? (isNotFound(st) ? st : { ...st, draft: null }) : api.getRun(runId)))
      .then(setRun, () => setRun('failed'));
  }, [api, runId]);
  useEffect(load, [load]);
  const active = run !== 'loading' && run !== 'failed' && !isNotFound(run) && run.state !== 'drafted' && run.state !== 'failed';
  useEffect(() => {
    if (!active) return undefined;
    const timer = setTimeout(load, POLL_MS);
    return () => clearTimeout(timer);
  }, [active, run, load]);
  if (run !== 'loading' && run !== 'failed' && isNotFound(run)) return <NotFoundPage />;
  const restart = (): void => {
    api.startDiscovery(issueTypeId).then((res) => (!isNotFound(res) && res.state === 'started' ? onRestart(res.runId) : load()), load);
  };
  let body;
  if (run === 'loading') body = <div aria-busy="true"><div className="skeleton" /><div className="skeleton" /></div>;
  else if (run === 'failed') body = <Message tone="danger" title={t('draft.error.title')} body={t('draft.error.body')} action={{ label: t('common.retry'), onClick: load }} />;
  else if (run.state === 'failed') {
    const retry = restart;
    const back = { label: t('draft.back'), onClick: onBack };
    body = canStart ? (
      <Message tone="danger" title={t('draft.run.failedTitle')} body={failureReason(run.errorCode)} meta={t('error.runId', { runId })} action={{ label: t('draft.run.retry'), onClick: retry }} secondary={back} />
    ) : (
      <Message tone="danger" title={t('draft.run.failedTitle')} body={failureReason(run.errorCode)} meta={t('error.runId', { runId })} secondary={back} />
    );
  }
  else if (run.state === 'drafted' && run.draft !== null) {
    body = (
      <>
        <DraftList draft={run.draft} />
        {canStart && (
          <p className="actions">
            <button type="button" className="button" onClick={restart}>{t('draft.approved.findAgain')}</button>
          </p>
        )}
      </>
    );
  }
  else if (run.state === 'drafted') body = <Message tone="danger" title={t('draft.error.title')} body={t('draft.error.body')} action={{ label: t('common.retry'), onClick: load }} />;
  else body = (<><RunProgress state={run.state} /><p className="muted">{t('draft.run.note')}</p></>);
  const done = run !== 'loading' && run !== 'failed' && !isNotFound(run) && run.state === 'drafted' && run.draft !== null;
  return (
    <main className="page">
      <p className="back"><button type="button" className="link-button" onClick={onBack}>{t('draft.back')}</button></p>
      <h1 className="page-title">{workType}</h1>
      <p className="visually-hidden" aria-live="polite">{done ? t('draft.run.doneLive', { count: run.draft?.steps.length ?? 0 }) : ''}</p>
      {body}
    </main>
  );
}

/** The project page (docs/design/screens/home.md), with the skeleton draft view. */
export function ProjectPage({ api }: { api: Api }) {
  const [view, setView] = useState<View>({ kind: 'home' });
  if (view.kind === 'run') {
    return (
      <RunView
        key={view.runId}
        api={api}
        runId={view.runId}
        workType={view.workType}
        issueTypeId={view.issueTypeId}
        canStart={view.canStart}
        onBack={() => setView({ kind: 'home' })}
        onRestart={(runId) => setView({ ...view, runId })}
      />
    );
  }
  return <Home api={api} onOpen={setView} />;
}
