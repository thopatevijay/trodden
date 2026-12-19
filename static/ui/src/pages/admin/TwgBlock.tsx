import { useCallback, useEffect, useRef, useState } from 'react';
import { isNotFound, type NotFound } from '../../api';
import { Message } from '../../components/Message';
import { useAutoRetry } from '../../components/useAutoRetry';
import { useSlow } from '../../components/useSlow';
import { t } from '../../i18n/t';

/**
 * The admin page's Teamwork Graph block (docs/design/screens/admin.md right rail, M4-08): the
 * connection state, published / pending / failed counts over current versions, the how-to-connect
 * steps when not connected, and Retry all when connected with anything pending or failed. It loads
 * on its own, so a failure here is the spec's "Partial" state: the rest of the page still works.
 */

export interface TwgCounts {
  published: number;
  pending: number;
  failed: number;
}
export type TwgStatusResponse = NotFound | { state: 'setting_up' } | { state: 'error'; reason: 'setup' } | { state: 'ready'; connection: 'connected' | 'not_connected'; counts: TwgCounts };
export type RetryAllResponse = NotFound | { ok: true; queued: number } | { ok: false; error: 'not_connected' | 'setup' };

export interface TwgApi {
  status(): Promise<TwgStatusResponse>;
  retryAll(): Promise<RetryAllResponse>;
}

/** The live API through the Forge bridge, loaded lazily so tests never touch it. */
export const bridgeTwgApi: TwgApi = {
  status: async () => (await import('@forge/bridge')).invoke<TwgStatusResponse>('twg.status', {}) as Promise<TwgStatusResponse>,
  retryAll: async () => (await import('@forge/bridge')).invoke<RetryAllResponse>('twg.retryAll', {}) as Promise<RetryAllResponse>,
};

/** While the backend answers `setting_up`, the status is asked again this often (as the health panel does). */
export const SETUP_POLL_MS = 2_000;
/** While queued, the counts are re-read this often, for at most `POLL_MAX` reads. */
export const POLL_MS = 5_000;
export const POLL_MAX = 24;

type Ready = Extract<TwgStatusResponse, { state: 'ready' }>;
type Data = TwgStatusResponse | 'loading' | 'failed';
type Retry = { kind: 'idle' } | { kind: 'busy' } | { kind: 'queued'; count: number; from: TwgCounts } | { kind: 'failed'; notConnected: boolean };

const sameCounts = (a: TwgCounts, b: TwgCounts): boolean => a.published === b.published && a.pending === b.pending && a.failed === b.failed;

function useTwg(api: TwgApi) {
  const [data, setData] = useState<Data>('loading');
  const [retry, setRetry] = useState<Retry>({ kind: 'idle' });
  const refresh = useCallback(() => {
    api.status().then(setData, () => setData('failed'));
  }, [api]);
  const reload = useCallback(() => {
    setData('loading');
    refresh();
  }, [refresh]);
  useEffect(reload, [reload]);
  // Setup still running: ask again, keeping the "Setting up" message (#51: it used to stay forever).
  const settingUp = data !== 'loading' && data !== 'failed' && !isNotFound(data) && data.state === 'setting_up';
  useEffect(() => {
    if (!settingUp) return undefined;
    const timer = setTimeout(refresh, SETUP_POLL_MS);
    return () => clearTimeout(timer);
  }, [settingUp, data, refresh]);
  // A failed load, or `error` while setup settles, retries by itself before showing red (#51).
  const failed = data === 'failed' || (data !== 'loading' && !isNotFound(data) && data.state === 'error');
  const auto = useAutoRetry(failed, reload);
  const load = () => {
    auto.reset();
    reload();
  };
  // Queued: re-read the counts until they change; the button shows "Queued" until then.
  const polls = useRef(0);
  useEffect(() => {
    if (retry.kind !== 'queued') return undefined;
    if (polls.current >= POLL_MAX) return undefined;
    const timer = setTimeout(() => {
      polls.current += 1;
      api.status().then(
        (next) => {
          if (isNotFound(next) || next.state !== 'ready') return;
          setData(next);
          setRetry((r) => (r.kind === 'queued' && !sameCounts(r.from, next.counts) ? { kind: 'idle' } : { ...r }));
        },
        () => setRetry((r) => ({ ...r })),
      );
    }, POLL_MS);
    return () => clearTimeout(timer);
  }, [api, retry]);
  const retryAll = (from: TwgCounts) => {
    setRetry({ kind: 'busy' });
    api.retryAll().then(
      (r) => {
        if ('ok' in r && r.ok) {
          polls.current = 0;
          setRetry({ kind: 'queued', count: r.queued, from });
        } else {
          setRetry({ kind: 'failed', notConnected: 'error' in r && r.error === 'not_connected' });
        }
      },
      () => setRetry({ kind: 'failed', notConnected: false }),
    );
  };
  return { data, load, retry, retryAll, retrying: auto.retrying };
}

function Counts({ counts }: { counts: TwgCounts }) {
  const items: [string, number][] = [[t('admin.twg.published'), counts.published], [t('admin.twg.pending'), counts.pending], [t('admin.twg.failed'), counts.failed]];
  return (
    <dl className="twg-counts" aria-label={t('admin.twg.counts')}>
      {items.map(([label, n]) => (
        <div key={label} className="twg-count">
          <dt>{label}</dt>
          <dd>{n}</dd>
        </div>
      ))}
    </dl>
  );
}

function ReadyBody({ data, retry, onRetry }: { data: Ready; retry: Retry; onRetry: (from: TwgCounts) => void }) {
  const connected = data.connection === 'connected';
  const due = data.counts.pending + data.counts.failed;
  const queued = retry.kind === 'queued';
  return (
    <>
      <p className="twg-status-line">
        <span className={`badge ${connected ? 'badge-success' : 'badge-neutral'} twg-chip`}>
          <span className={connected ? 'badge-icon' : 'badge-icon badge-icon-broken'} aria-hidden="true" />
          {connected ? t('status.connected') : t('status.notConnected')}
        </span>
      </p>
      <p className="twg-body">{connected ? t('admin.twg.connected.body') : t('admin.twg.notConnected.body')}</p>
      {!connected && (
        <details className="twg-howto">
          <summary>{t('admin.twg.howTo')}</summary>
          <ol>
            <li>{t('admin.twg.step1')}</li>
            <li>{t('admin.twg.step2')}</li>
            <li>{t('admin.twg.step3')}</li>
          </ol>
        </details>
      )}
      <h3 className="twg-counts-title">{t('admin.twg.counts')}</h3>
      <div className="twg-counts-row">
        <Counts counts={data.counts} />
        {connected && due > 0 && (
          <button type="button" className="button twg-retry-all" onClick={() => onRetry(data.counts)} disabled={retry.kind === 'busy' || queued} aria-busy={retry.kind === 'busy'}>
            {queued ? t('admin.twg.queued') : t('admin.twg.retryAll')}
          </button>
        )}
      </div>
      <p className="twg-live" role="status">{queued ? t('admin.twg.queuedBody', { count: retry.count }) : ''}</p>
      {retry.kind === 'failed' && (
        <p className="message message-danger twg-retry-error" role="alert">
          <span className="error-icon" aria-hidden="true" />
          {retry.notConnected ? t('admin.twg.retryNotConnected') : t('admin.twg.retryError')}
        </p>
      )}
    </>
  );
}

export function TwgBlock({ api = bridgeTwgApi }: { api?: TwgApi }) {
  const { data, load, retry, retryAll, retrying } = useTwg(api);
  // Past 2 s of loading, automatic retries included, say so (admin.md Loading; #51 design review).
  const slow = useSlow(data === 'loading' || retrying);
  if (data !== 'loading' && data !== 'failed' && isNotFound(data)) return null;
  let body;
  if (data === 'loading' || retrying) {
    body = (
      <div className="twg-skeleton" aria-busy="true">
        <div className="skeleton skeleton-short" /><div className="skeleton" /><div className="skeleton" />
        {slow && <p className="muted" role="status">{t('common.loading.slow')}</p>}
      </div>
    );
  } else if (data === 'failed' || data.state === 'error') {
    body = <Message level={3} tone="danger" title={t('admin.twg.error')} body={t('admin.twg.errorBody')} action={{ label: t('common.retry'), onClick: load }} />;
  } else if (data.state === 'setting_up') {
    body = <Message level={3} tone="information" title={t('common.settingUp')} body={t('common.settingUp.body')} />;
  } else {
    body = <ReadyBody data={data} retry={retry} onRetry={retryAll} />;
  }
  return (
    <section className="health twg-admin" aria-labelledby="twg-admin-title">
      <h2 id="twg-admin-title" className="section-heading">{t('admin.twg.title')}</h2>
      {body}
    </section>
  );
}
