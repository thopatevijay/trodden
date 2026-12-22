import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { Badge } from '../../components/Icon';
import { Notice as Block, type Tone } from '../../components/Message';
import { ModalConfirm } from '../../components/ModalConfirm';
import { Skeleton } from '../../components/Skeleton';
import { t, type MessageKey } from '../../i18n/t';
import { stepFailureText } from '../../screens/admin/sample/failureText';
import { SimulateWork } from '../../screens/admin/sample/SimulateWork';
import type { FailureReason, SampleApi, SampleError, SampleResponse, SampleStatus } from './sampleApi';

/**
 * The admin page's sample workspace (docs/design/screens/admin.md, ADR-0021, M2-04): none,
 * seeding, ready, failed (resumable), removing, removed, and a previous install's sample. The
 * server decides every state; this only renders it and polls while work is running. "Simulate new
 * work" (M3-05) is the ready state's primary action, polled while a batch runs.
 */

export const POLL_MS = 2_000;
const SLOW_MS = 2_000;

type Load = { kind: 'loading' } | { kind: 'error' } | { kind: 'notFound' } | { kind: 'settingUp' } | { kind: 'ready'; status: SampleStatus };
type Confirm = 'remove' | 'deletePrevious' | null;
/** One resolver call (an interface, so the strings check never reads a generic as JSX text). */
interface Action {
  (): Promise<SampleResponse>;
}

const ERROR_KEY: Readonly<Record<Exclude<SampleError['error'], 'not_found' | 'setting_up'>, MessageKey>> = {
  exists: 'admin.sample.error.exists',
  no_free_key: 'admin.sample.error.noFreeKey',
  not_allowed: 'admin.sample.error.notAllowed',
  jira: 'admin.sample.error.jira',
  no_version: 'admin.sample.error.noVersion',
  not_ready: 'admin.sample.error.notReady',
};

const REASON_KEY: Readonly<Record<Exclude<FailureReason, 'foreign_items'>, MessageKey>> = {
  rate_limited: 'admin.sample.failed.reasonJira',
  forbidden: 'admin.sample.failed.reasonPermission',
  stalled: 'admin.sample.failed.reasonStalled',
  // Worded with their detail by `stepFailureText`; these are the fallbacks without one.
  missing_permission: 'admin.sample.failed.reasonPermission',
  no_transition: 'admin.sample.failed.reasonOther',
  workflow_mismatch: 'admin.sample.failed.reasonWorkflowMismatch',
  transition_refused: 'admin.sample.failed.reasonOther',
  edit_refused: 'admin.sample.failed.reasonOther',
  other: 'admin.sample.failed.reasonOther',
};

const simulating = (s: SampleStatus): boolean => s.state === 'ready' && s.simulation.available && s.simulation.batch?.state === 'running';
const running = (l: Load): boolean => l.kind === 'settingUp' || (l.kind === 'ready' && (l.status.state === 'seeding' || l.status.state === 'removing' || simulating(l.status)));

function toLoad(r: SampleResponse): Load {
  if (r.ok) return { kind: 'ready', status: r };
  return r.error === 'not_found' ? { kind: 'notFound' } : r.error === 'setting_up' ? { kind: 'settingUp' } : { kind: 'error' };
}

/** Status, polling while seeding or removing, and one action at a time. */
function useSample(api: SampleApi) {
  const [load, setLoad] = useState<Load>({ kind: 'loading' });
  const [slow, setSlow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<MessageKey | null>(null);
  const refresh = useCallback(() => {
    api.status().then((r) => setLoad(toLoad(r)), () => setLoad({ kind: 'error' }));
  }, [api]);
  useEffect(() => {
    refresh();
    const timer = setTimeout(() => setSlow(true), SLOW_MS);
    return () => clearTimeout(timer);
  }, [refresh]);
  useEffect(() => {
    if (!running(load)) return undefined;
    const timer = setTimeout(refresh, POLL_MS);
    return () => clearTimeout(timer);
  }, [load, refresh]);
  const act = useCallback(
    (fn: Action) => {
      setBusy(true);
      setActionError(null);
      fn()
        .then((r) => {
          if (r.ok || r.error === 'not_found' || r.error === 'setting_up') setLoad(toLoad(r));
          else setActionError(ERROR_KEY[r.error]);
        }, () => setActionError('admin.sample.error.jira'))
        .finally(() => setBusy(false));
    },
    [],
  );
  return { load, slow, busy, actionError, refresh, act };
}

function Buttons({ children }: { children: React.ReactNode }) {
  return <p className="actions">{children}</p>;
}

function Btn({ label, onClick, primary = false, danger = false, disabled = false, returnFocus }: { label: string; onClick: () => void; primary?: boolean; danger?: boolean; disabled?: boolean; returnFocus?: string }) {
  const tone = primary ? ' button-primary' : danger ? ' button-danger' : '';
  return (
    <button type="button" className={`button${tone}`} onClick={onClick} disabled={disabled} data-return-focus={returnFocus}>
      {label}
    </button>
  );
}

/** Determinate progress: a native <progress> (no inline width under the Forge CSP) and the count as text. */
function Progress({ label, done, total, note }: { label: string; done: number; total: number; note?: string }) {
  const id = useId();
  return (
    <div className="progress">
      <progress id={id} className="sample-progress" value={done} max={Math.max(total, 1)} aria-label={t('admin.sample.progressLabel')} />
      <p className="progress-text">
        <label htmlFor={id}>{label}</label>
      </p>
      {note !== undefined && <p className="muted">{note}</p>}
    </div>
  );
}

/** The newest simulate batch's state on a ready sample, else null. */
const batchState = (s: SampleStatus): string | null => (s.state === 'ready' && s.simulation.available ? (s.simulation.batch?.state ?? null) : null);

/** Polite announcements for seeding, simulating and removing: start, every 10 cases, and finish (admin.md, Accessibility). */
function useAnnouncement(load: Load): string {
  const [text, setText] = useState('');
  const last = useRef<{ state: string; bucket: number; batch: string | null } | null>(null);
  useEffect(() => {
    if (load.kind !== 'ready') return;
    const s = load.status;
    const bucket = s.state === 'seeding' || s.state === 'removing' ? Math.floor(s.done / 10) : -1;
    const batch = batchState(s);
    const prev = last.current;
    last.current = { state: s.state, bucket, batch };
    if (prev === null) return;
    if (batch === 'running' && prev.batch !== 'running') setText(t('admin.sample.live.simulateStarted'));
    else if (batch === 'done' && prev.batch === 'running') setText(t('admin.sample.live.simulateFinished'));
    else if (s.state === 'seeding' && prev.state !== 'seeding') setText(t('admin.sample.live.started'));
    else if ((s.state === 'seeding' || s.state === 'removing') && bucket > prev.bucket) setText(s.state === 'seeding' ? t('admin.sample.seeding', { done: s.done, total: s.total }) : t('admin.sample.removing', { done: s.done, total: s.total }));
    else if (s.state === 'ready' && prev.state !== 'ready') setText(t('admin.sample.live.finished'));
    else if (s.state === 'removed' && prev.state !== 'removed') setText(t('admin.sample.live.removed'));
  }, [load]);
  return text;
}

interface ConfirmProps {
  readonly title: string;
  readonly body: string;
  readonly action: string;
  readonly busy: boolean;
  readonly onConfirm: () => void;
  readonly onCancel: () => void;
}

/** Danger confirmation that names the project key (components.md §12): a modal; Cancel and Esc return focus. */
function ConfirmPanel({ title, body, action, busy, onConfirm, onCancel, returnKey = 'sample-remove' }: ConfirmProps & { returnKey?: string }) {
  return <ModalConfirm title={title} body={body} primary={{ label: action, onClick: onConfirm, danger: true }} busy={busy} onCancel={onCancel} returnKey={returnKey} />;
}

interface StateProps {
  readonly status: SampleStatus;
  readonly api: SampleApi;
  readonly busy: boolean;
  readonly act: (fn: Action) => void;
  readonly confirm: Confirm;
  readonly setConfirm: (c: Confirm) => void;
}

function NoneOrRemoved({ status, api, busy, act }: StateProps) {
  return (
    <>
      {status.state === 'removed' && (
        <Block tone="success" role="status">
          <h3>{t('admin.sample.removed.title')}</h3>
          <p>{t('admin.sample.removed.body', { key: status.key })}</p>
        </Block>
      )}
      <h3 className="sample-subtitle">{t('admin.sample.empty.title')}</h3>
      <p>{t('admin.sample.empty.body')}</p>
      <Buttons>
        <Btn label={t('admin.sample.load')} primary disabled={busy} onClick={() => act(() => api.load())} />
      </Buttons>
    </>
  );
}

function Ready({ status, api, busy, act, confirm, setConfirm }: StateProps) {
  if (status.state !== 'ready') return null;
  return (
    <>
      <p>
        {t('admin.sample.ready', { workType: status.workType, key: status.key, count: status.cases })}{' '}
        <Badge family="neutral" icon="clipboard">{t('common.sampleData')}</Badge>
      </p>
      <SimulateWork sampleKey={status.key} simulation={status.simulation} busy={busy} onSimulate={() => act(() => api.simulate())} />
      <Buttons>
        <Btn label={t('admin.sample.open')} onClick={() => void api.openProject(status.key)} />
        <Btn label={t('admin.sample.remove')} onClick={() => setConfirm('remove')} disabled={busy || simulating(status)} returnFocus="sample-remove" />
      </Buttons>
      {confirm === 'remove' && (
        <ConfirmPanel
          title={t('admin.sample.removeConfirm.title')}
          body={t('admin.sample.removeConfirm.body', { key: status.key })}
          action={t('admin.sample.removeConfirm.action')}
          busy={busy}
          onConfirm={() => act(() => api.remove())}
          onCancel={() => setConfirm(null)}
        />
      )}
    </>
  );
}

function Failed({ status, api, busy, act, confirm, setConfirm }: StateProps) {
  if (status.state !== 'failed') return null;
  const removing = status.during === 'removing';
  const reason =
    status.reason === 'foreign_items'
      ? t('admin.sample.failed.reasonForeign', { key: status.key })
      : (stepFailureText(status.reason, status.detail, status.key) ?? t(removing && status.reason === 'stalled' ? 'admin.sample.failed.reasonStalledRemove' : REASON_KEY[status.reason]));
  return (
    <>
      <Block tone="danger" role="alert">
        <h3>{t(removing ? 'admin.sample.failed.removeTitle' : 'admin.sample.failed.title')}</h3>
        <p>{removing && status.reason === 'foreign_items' ? reason : t('admin.sample.failed.reason', { done: status.done, total: status.total, reason })}</p>
        <Buttons>
          {removing ? (
            <Btn label={t('admin.sample.retryRemove')} primary disabled={busy} onClick={() => act(() => api.remove())} />
          ) : (
            <>
              <Btn label={t('admin.sample.resume')} primary disabled={busy} onClick={() => act(() => api.resume())} />
              <Btn label={t('admin.sample.remove')} disabled={busy} onClick={() => setConfirm('remove')} returnFocus="sample-remove" />
            </>
          )}
        </Buttons>
      </Block>
      {confirm === 'remove' && (
        <ConfirmPanel
          title={t('admin.sample.removeConfirm.title')}
          body={t('admin.sample.removeConfirm.body', { key: status.key })}
          action={t('admin.sample.removeConfirm.action')}
          busy={busy}
          onConfirm={() => act(() => api.remove())}
          onCancel={() => setConfirm(null)}
        />
      )}
    </>
  );
}

function Previous({ status, api, busy, act, confirm, setConfirm }: StateProps) {
  if (status.state !== 'previous') return null;
  return (
    <Block tone="warning">
      <h3>{t('admin.sample.previous.title')}</h3>
      <p>{t(status.canAdopt ? 'admin.sample.previous.body' : 'admin.sample.previous.bodyUnfinished', { key: status.key })}</p>
      <Buttons>
        {status.canAdopt && <Btn label={t('admin.sample.adopt')} primary disabled={busy} onClick={() => act(() => api.adopt())} />}
        <Btn label={t('admin.sample.deletePrevious')} disabled={busy} onClick={() => setConfirm('deletePrevious')} returnFocus="sample-delete" />
      </Buttons>
      {confirm === 'deletePrevious' && (
        <ConfirmPanel
          title={t('admin.sample.deleteConfirm.title', { key: status.key })}
          body={t('admin.sample.deleteConfirm.body')}
          action={t('admin.sample.deleteConfirm.action', { key: status.key })}
          busy={busy}
          onConfirm={() => act(() => api.remove())}
          onCancel={() => setConfirm(null)}
          returnKey="sample-delete"
        />
      )}
    </Block>
  );
}

function SampleBody(props: StateProps) {
  const { status } = props;
  if (status.state === 'seeding') return <Progress label={t('admin.sample.seeding', { done: status.done, total: status.total })} done={status.done} total={status.total} note={t('admin.sample.seedingNote')} />;
  if (status.state === 'removing') return <Progress label={t('admin.sample.removing', { done: status.done, total: status.total })} done={status.done} total={status.total} />;
  if (status.state === 'ready') return <Ready {...props} />;
  if (status.state === 'failed') return <Failed {...props} />;
  if (status.state === 'previous') return <Previous {...props} />;
  return <NoneOrRemoved {...props} />;
}

function Section({ children, live }: { children: React.ReactNode; live: string }) {
  return (
    <section className="sample-section" aria-labelledby="sample-title">
      <h2 id="sample-title" className="section-heading">
        {t('admin.sample.title')}
      </h2>
      {children}
      <p className="visually-hidden" aria-live="polite">
        {live}
      </p>
    </section>
  );
}

/** A page-level notice (setting up, not found, load error): its heading is an h2 under the page h1. */
function Notice({ tone, title, body, role, children }: { tone: Tone; title: string; body: string; role?: 'status' | 'alert'; children?: React.ReactNode }) {
  return (
    <Block tone={tone} {...(role === undefined ? {} : { role })}>
      <h2>{title}</h2>
      <p>{body}</p>
      {children}
    </Block>
  );
}

function PageBody({ load, slow, refresh, state }: { load: Load; slow: boolean; refresh: () => void; state: Omit<StateProps, 'status'> }) {
  if (load.kind === 'loading') {
    return (
      <div aria-busy="true">
        <Skeleton shape="line" lines={[70, 100]} />
        <Skeleton shape="row" lines={[40]} />
        {slow && <p className="muted" role="status">{t('common.loading.slow')}</p>}
      </div>
    );
  }
  if (load.kind === 'settingUp') return <Notice tone="information" role="status" title={t('common.settingUp')} body={t('common.settingUp.body')} />;
  if (load.kind === 'notFound') return <Notice tone="neutral" title={t('common.notFound.title')} body={t('common.notFound.body')} />;
  if (load.kind === 'error') {
    return (
      <Notice tone="danger" title={t('admin.error.title')} body={t('admin.error.body')}>
        <Buttons>
          <Btn label={t('common.retry')} primary onClick={refresh} />
        </Buttons>
      </Notice>
    );
  }
  return <SampleBody status={load.status} {...state} />;
}

/** The sample workspace section of the admin page, with its own page-level notices. */
export function SampleSection({ api }: { api: SampleApi }) {
  const { load, slow, busy, actionError, refresh, act } = useSample(api);
  const [confirm, setConfirm] = useState<Confirm>(null);
  const live = useAnnouncement(load);
  const run = useCallback((fn: Action) => (setConfirm(null), act(fn)), [act]);
  const state = { api, busy, act: run, confirm, setConfirm };
  if (load.kind === 'settingUp' || load.kind === 'notFound' || load.kind === 'error') return <PageBody load={load} slow={slow} refresh={refresh} state={state} />;
  return (
    <Section live={live}>
      {actionError !== null && (
        <Block tone="danger" role="alert">
          <p>{t(actionError)}</p>
        </Block>
      )}
      <PageBody load={load} slow={slow} refresh={refresh} state={state} />
    </Section>
  );
}

/** The sample section alone on a page (tests and the preview). */
export function SampleWorkspace({ api }: { api: SampleApi }) {
  return (
    <main className="page admin-page">
      <h1 className="page-title">{t('admin.title')}</h1>
      <SampleSection api={api} />
    </main>
  );
}
