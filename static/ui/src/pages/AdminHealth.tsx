import { useCallback, useEffect, useState } from 'react';
import { isNotFound, type AdminApi, type AdminHealth as Health, type HealthReady, type HealthRun } from '../api';
import { Message, Notice } from '../components/Message';
import { Skeleton } from '../components/Skeleton';
import { StatusBadge } from '../components/StatusBadge';
import { useAutoRetry } from '../components/useAutoRetry';
import { t, type MessageKey } from '../i18n/t';

/** Health panel of the admin page (docs/design/screens/admin.md, M1-04). Site admins only (server-side). */
const SLOW_MS = 2_000;
const SETUP_POLL_MS = 2_000;

/** Run error codes: the pipeline's (M2-03) and the walking skeleton's (M1-03, older runs). */
const CODES: Readonly<Record<string, MessageKey>> = {
  JIRA_RATE_LIMITED: 'admin.health.code.rate_limited',
  rate_limited: 'admin.health.code.rate_limited',
  JIRA_ERROR: 'admin.health.code.jira_error',
  jira_error: 'admin.health.code.jira_error',
  JIRA_TIMEOUT: 'admin.health.code.timeout',
  NOT_ENOUGH_SIGNAL: 'admin.health.code.not_enough_signal',
  no_resolved_items: 'admin.health.code.no_resolved_items',
  NO_DOMINANT_PATH: 'admin.health.code.no_dominant_path',
  INVALID_DRAFT: 'admin.health.code.invalid_draft',
  invalid_draft: 'admin.health.code.invalid_draft',
  bad_run: 'admin.health.code.bad_run',
  INTERNAL: 'admin.health.code.internal',
  internal: 'admin.health.code.internal',
};
const reason = (code: string): string => {
  const key = CODES[code];
  return key === undefined ? t('admin.health.code.other', { code }) : t(key);
};

/** The budget day is a UTC day (ADR-0013): formatted in the viewer's locale, in UTC. */
const utcDay = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeZone: 'UTC' });
const usd = new Intl.NumberFormat('en', { style: 'currency', currency: 'USD', maximumFractionDigits: 2, minimumFractionDigits: 2 });

function useHealth(api: AdminApi) {
  const [data, setData] = useState<Health | 'loading' | 'failed'>('loading');
  const [slow, setSlow] = useState(false);
  const load = useCallback(() => {
    api.adminHealth().then(setData, () => setData('failed'));
  }, [api]);
  useEffect(() => {
    load();
    const timer = setTimeout(() => setSlow(true), SLOW_MS);
    return () => clearTimeout(timer);
  }, [load]);
  const settingUp = data !== 'loading' && data !== 'failed' && !isNotFound(data) && data.state === 'setting_up';
  useEffect(() => {
    if (!settingUp) return undefined;
    const timer = setTimeout(load, SETUP_POLL_MS);
    return () => clearTimeout(timer);
  }, [settingUp, data, load]);
  const reload = useCallback(() => {
    setData('loading');
    load();
  }, [load]);
  // A failed load, or the backend's `error` while setup settles, retries by itself before showing red (#51).
  const failed = data === 'failed' || (data !== 'loading' && !isNotFound(data) && data.state === 'error');
  const auto = useAutoRetry(failed, reload);
  const retry = () => {
    auto.reset();
    reload();
  };
  return { data, slow, retry, retrying: auto.retrying };
}

type When = { readonly date: Intl.DateTimeFormat; readonly time: Intl.DateTimeFormat };
/** "10 Dec 2026 at 10:42" (`common.at`), in the viewer's time zone. */
const at = (ms: number, when: When): string => t('common.at', { date: when.date.format(ms), time: when.time.format(ms) });

function RunItem({ run, when }: { run: HealthRun; when: When }) {
  const facts = [
    run.casesN === null ? null : t('admin.health.runs.cases', { count: run.casesN }),
    run.collectMs === null ? null : t('admin.health.runs.collectMs', { ms: run.collectMs }),
    run.mineMs === null ? null : t('admin.health.runs.mineMs', { ms: run.mineMs }),
    run.labelMs === null ? null : t('admin.health.runs.labelMs', { ms: run.labelMs }),
    run.tokens > 0 ? t('admin.health.runs.tokens', { count: run.tokens }) : null,
  ].filter((f): f is string => f !== null);
  return (
    <li className="health-run">
      <span className="health-run-head">
        <span className="row-name">{run.workType.name ?? t('admin.health.runs.unknownType', { id: run.workType.id })}</span>
        <StatusBadge run={run.state} current={run.approvedN} />
      </span>
      {run.workType.name === null && <span className="row-meta">{t('admin.health.runs.unknownTypeHint')}</span>}
      {run.state === 'failed' && run.errorCode !== null && <span className="health-reason">{reason(run.errorCode)}</span>}
      {facts.length > 0 && <ul className="health-facts">{facts.map((f) => <li key={f}>{f}</li>)}</ul>}
      <span className="row-meta">{t('admin.health.runs.started', { time: at(run.createdAt, when) })}</span>
    </li>
  );
}

function Sections({ health, api, when }: { health: HealthReady; api: AdminApi; when: When }) {
  const { runs, failures, spend, pending } = health;
  return (
    <>
      <section className="health-section" aria-labelledby="health-runs">
        <h3 id="health-runs">{t('admin.health.runs')}</h3>
        {runs.length === 0 ? (
          <Notice tone="neutral">
            <p className="health-empty-title">{t('admin.health.runs.empty')}</p>
            <p>{t('admin.health.runs.emptyBody')}</p>
          </Notice>
        ) : (
          <ul className="health-list">{runs.map((r) => <RunItem key={r.runId} run={r} when={when} />)}</ul>
        )}
      </section>
      <section className="health-section" aria-labelledby="health-failures">
        <h3 id="health-failures">{t('admin.health.failures.title')}</h3>
        {failures.total === 0 ? (
          <p>{t('admin.health.failures.none')}</p>
        ) : (
          <>
            <p className="health-value">{t('admin.health.failures.total', { count: failures.total })}</p>
            <ul className="health-codes">
              {failures.byCode.map((f) => (
                <li key={f.code}>
                  <span>{reason(f.code)}</span>
                  <span className="count">{t('admin.health.failures.item', { count: f.count })}</span>
                </li>
              ))}
            </ul>
          </>
        )}
      </section>
      <section className="health-section" aria-labelledby="health-spend">
        <h3 id="health-spend">{t('admin.health.spend')}</h3>
        {spend === null ? (
          <p>{t('admin.health.spendNone')}</p>
        ) : (
          <>
            <p className="health-value">{t('admin.health.spendValue', { used: spend.tokensIn + spend.tokensOut, cap: spend.cap })}</p>
            <p>{t('admin.health.spendCost', { cost: usd.format(spend.costUsd) })}</p>
            {spend.tokensIn + spend.tokensOut >= spend.cap && <Notice tone="warning" className="health-capped"><p>{t('admin.health.spendCapped')}</p></Notice>}
            <p className="row-meta">{t('admin.health.spendDay', { day: utcDay.format(new Date(`${spend.day}T00:00:00Z`)) })}</p>
          </>
        )}
      </section>
      <section className="health-section" aria-labelledby="health-pending">
        <h3 id="health-pending">{t('admin.health.pending')}</h3>
        {pending === 0 ? (
          <p className="health-value">{t('admin.health.pendingNone')}</p>
        ) : (
          <>
            <p className="health-value">{t('admin.health.pendingValue', { count: pending })}</p>
            <p className="row-meta">{t('admin.health.pendingHint')}</p>
          </>
        )}
      </section>
      <section className="health-section" aria-labelledby="health-console">
        <h3 id="health-console">{t('admin.health.console')}</h3>
        <p>{t('admin.health.consoleBody')}</p>
        <p>
          <button type="button" className="button" onClick={() => api.open(health.consoleUrl)}>{t('admin.health.consoleLink')}</button>
        </p>
      </section>
    </>
  );
}

/**
 * The admin page with its health panel. `timeZone` is the viewer's Jira time zone when known (ADR-0018).
 * `embedded` renders only the health section, for the admin page that also holds the sample (M2-04).
 */
export function AdminHealth({ api, timeZone, embedded = false }: { api: AdminApi; timeZone?: string; embedded?: boolean }) {
  const { data, slow, retry, retrying } = useHealth(api);
  if (data !== 'loading' && data !== 'failed' && isNotFound(data)) {
    if (embedded) return null;
    return (
      <main className="page page-admin">
        <h1 className="page-title">{t('admin.title')}</h1>
        <Message tone="neutral" title={t('common.notFound.title')} body={t('admin.notFound.body')} />
      </main>
    );
  }
  const when = { date: new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', ...(timeZone === undefined ? {} : { timeZone }) }), time: new Intl.DateTimeFormat(undefined, { timeStyle: 'short', ...(timeZone === undefined ? {} : { timeZone }) }) };
  let body;
  if (data === 'loading' || retrying) {
    body = (
      <div aria-busy="true">
        <Skeleton shape="line" lines={[40, 100, 70, 55]} />
        {slow && <p className="muted" role="status">{t('common.loading.slow')}</p>}
      </div>
    );
  } else if (data === 'failed' || data.state === 'error') {
    body = <Message level={3} tone="danger" title={t('admin.health.error')} body={t('admin.health.errorBody')} action={{ label: t('common.retry'), onClick: retry }} />;
  } else if (data.state === 'setting_up') {
    // Sections stay hidden until ready (admin.md). On the admin page the page-level notice already says
    // "Setting up", so the rail adds nothing; alone, the notice replaces the panel's heading and lead.
    if (embedded) return null;
    return (
      <main className="page page-admin">
        <h1 className="page-title">{t('admin.title')}</h1>
        <Message tone="information" title={t('common.settingUp')} body={t('common.settingUp.body')} />
      </main>
    );
  } else {
    body = <Sections health={data} api={api} when={when} />;
  }
  const panel = (
    <section className="health" aria-labelledby="health-title">
      <h2 id="health-title" className="section-heading">{t('admin.health.title')}</h2>
      <p className="lead">{t('admin.health.lead')}</p>
      {body}
    </section>
  );
  if (embedded) return panel;
  return (
    <main className="page page-admin">
      <h1 className="page-title">{t('admin.title')}</h1>
      {panel}
    </main>
  );
}
