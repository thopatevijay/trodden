import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { isNotFound } from '../../../api';
import { t, type MessageKey } from '../../../i18n/t';
import type { AlertView, Decision, DriftApi, DriftCase, DriftListView, ResolvedView } from './driftApi';
import { WorkflowBanner } from './WorkflowBanner';

/**
 * The drift section of an approved procedure (drift.md, M3-04): the conformance rate since vN, the
 * "Workflow changed" banner (never an alert), and one card per open alert with the cases behind it
 * and the owner's three decisions, each confirmed first. Counts only: no dates or durations.
 */

type Load = { kind: 'loading' } | { kind: 'error' } | { kind: 'notFound' } | { kind: 'ready'; view: DriftListView };
type Choice = 'reconfirm' | 'revise' | 'exception';

const TITLE: Readonly<Record<AlertView['kind'], MessageKey>> = { skipped: 'drift.title.skipped', extra: 'drift.title.added', order: 'drift.title.order', wrong_branch: 'drift.title.wrongBranch' };
const SUMMARY: Readonly<Record<AlertView['kind'], MessageKey>> = { skipped: 'drift.summary.skipped', extra: 'drift.summary.added', order: 'drift.summary.order', wrong_branch: 'drift.summary.wrongBranch' };

const stepOf = (a: Pick<AlertView, 'label' | 'statusId' | 'deviationKey'>): string => a.label ?? t('issuePanel.step.unnamed', { id: a.statusId ?? a.deviationKey });

function useDrift(api: DriftApi, procedureId: string): [Load, () => void] {
  const [load, setLoad] = useState<Load>({ kind: 'loading' });
  const reload = useCallback(() => {
    api.list(procedureId).then((r) => setLoad(isNotFound(r) ? { kind: 'notFound' } : { kind: 'ready', view: r }), () => setLoad({ kind: 'error' }));
  }, [api, procedureId]);
  useEffect(reload, [reload]);
  return [load, reload];
}

function Cases({ cases, open }: { cases: readonly DriftCase[]; open: (key: string) => void }) {
  const shown = cases.filter((c): c is DriftCase & { key: string } => c.key !== null);
  return (
    <ul className="drift-cases">
      {shown.map((c) => (
        <li key={c.id}>
          <button type="button" className="link-button" onClick={() => open(c.key)}>{c.key}</button>
        </li>
      ))}
    </ul>
  );
}

interface ConfirmProps {
  readonly choice: Choice;
  readonly alert: AlertView;
  readonly version: number;
  readonly busy: boolean;
  readonly error: MessageKey | null;
  readonly onConfirm: (note: string) => void;
  readonly onCancel: () => void;
  /** Someone else decided first: the primary becomes Reload. */
  readonly onReload: () => void;
}

const CONFIRM: Readonly<Record<Choice, { title: MessageKey; body: MessageKey; action: MessageKey }>> = {
  reconfirm: { title: 'drift.confirm.reconfirm.title', body: 'drift.confirm.reconfirm.body', action: 'drift.action.reconfirm' },
  revise: { title: 'drift.confirm.revise.title', body: 'drift.confirm.revise.body', action: 'drift.action.revise' },
  exception: { title: 'drift.confirm.exception.title', body: 'drift.confirm.exception.body', action: 'drift.action.exception' },
};

/** The confirm step for one decision: names its consequence; focus moves in, Cancel and Esc return. */
function Confirm({ choice, alert, version, busy, error, onConfirm, onCancel, onReload }: ConfirmProps) {
  const titleId = useId();
  const bodyId = useId();
  const noteId = useId();
  const helpId = useId();
  const [note, setNote] = useState('');
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => heading.current?.focus(), []);
  const vars = { version, next: version + 1, count: alert.k };
  const c = CONFIRM[choice];
  return (
    <div className="message message-warning confirm" role="alertdialog" aria-labelledby={titleId} aria-describedby={bodyId} onKeyDown={(e) => e.key === 'Escape' && onCancel()}>
      <h4 id={titleId} ref={heading} tabIndex={-1}>{t(c.title, vars)}</h4>
      <p id={bodyId}>{t(c.body, vars)}</p>
      {choice === 'exception' && (
        <p className="field">
          <label htmlFor={noteId}>{t('drift.exception.noteLabel')}</label>
          <textarea id={noteId} className="textarea" maxLength={280} rows={3} value={note} aria-describedby={helpId} onChange={(e) => setNote(e.target.value)} />
          <span id={helpId} className="muted">{t('drift.exception.noteHelp')}</span>
        </p>
      )}
      {error !== null && <p className="field-error" role="alert"><span className="status-icon status-icon-error" aria-hidden="true" />{t(error)}</p>}
      <p className="actions">
        {error === 'drift.decide.conflict' ? (
          <button type="button" className="button button-primary" onClick={onReload}>{t('common.reload')}</button>
        ) : (
          <button type="button" className={busy ? 'button button-primary is-loading' : 'button button-primary'} aria-disabled={busy} aria-busy={busy} onClick={() => !busy && onConfirm(note)}>
            {busy && <span className="spinner" aria-hidden="true" />}
            {t(c.action, vars)}
          </button>
        )}
        <button type="button" className="button" disabled={busy} onClick={onCancel}>{t('common.cancel')}</button>
      </p>
    </div>
  );
}

interface CardProps {
  readonly alert: AlertView;
  readonly view: DriftListView & { versionN: number };
  readonly api: DriftApi;
  readonly onDecided: (flag: string) => void;
  readonly onRevised: (runId: string) => void;
  readonly onReload: () => void;
}

function decisionError(r: Decision | { ok: false; error: 'not_found' }): MessageKey {
  if (r.ok) return 'drift.decide.error';
  return r.error === 'CONFLICT' ? 'drift.decide.conflict' : r.error === 'bad_request' ? 'drift.decide.badNote' : 'drift.decide.error';
}

function AlertCard({ alert, view, api, onDecided, onRevised, onReload }: CardProps) {
  const version = view.versionN;
  const [choice, setChoice] = useState<Choice | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<MessageKey | null>(null);
  // The decision buttons re-mount after the dialog closes, so focus returns by choice, not by element.
  const buttons = useRef<Partial<Record<Choice, HTMLButtonElement | null>>>({});
  const ids = { reconfirm: useId(), revise: useId(), exception: useId() };
  const step = stepOf(alert);
  const vars = { k: alert.k, n: alert.windowN, version, step, status: step };
  const cancel = (): void => {
    const was = choice;
    setChoice(null);
    setError(null);
    setTimeout(() => (was === null ? undefined : buttons.current[was]?.focus()), 0);
  };
  const confirm = (note: string): void => {
    if (choice === null) return;
    setBusy(true);
    setError(null);
    const call = choice === 'reconfirm' ? api.reconfirm(view.procedureId, alert.id) : choice === 'revise' ? api.revise(view.procedureId, alert.id) : api.exception(view.procedureId, alert.id, note);
    call
      .then((r) => {
        if (!r.ok) return setError(decisionError(r));
        if (choice === 'revise' && r.runId !== undefined) return onRevised(r.runId);
        onDecided(choice === 'reconfirm' ? t('drift.flag.reconfirmed', { version }) : t('drift.flag.exception'));
      }, () => setError('drift.decide.error'))
      .finally(() => setBusy(false));
  };
  const actions: { choice: Choice; label: string; help: string }[] = [
    { choice: 'reconfirm', label: t('drift.action.reconfirm', { version }), help: t('drift.action.reconfirmHelp') },
    { choice: 'revise', label: t('drift.action.revise', { next: version + 1 }), help: t('drift.action.reviseHelp') },
    { choice: 'exception', label: t('drift.action.exception'), help: t('drift.action.exceptionHelp', { version }) },
  ];
  return (
    <article className="drift-card" aria-labelledby={`${alert.id}-title`}>
      <h3 id={`${alert.id}-title`} className="drift-title">
        {t(TITLE[alert.kind], vars)}{' '}
        <span className="badge badge-warning"><span className="badge-icon" aria-hidden="true" />{t('status.driftOpen', { count: 1 })}</span>
      </h3>
      <p>{t(SUMMARY[alert.kind], vars)}</p>
      <p className="muted">{t('drift.threshold', { k: view.threshold.k, n: view.threshold.n })}</p>
      <h4 className="drift-h4">{t('drift.cases.deviated', { count: alert.deviated.length })}</h4>
      <Cases cases={alert.deviated} open={(k) => api.openIssue(k)} />
      <h4 className="drift-h4">{t('drift.cases.followed', { version, count: alert.followed.length })}</h4>
      <Cases cases={alert.followed} open={(k) => api.openIssue(k)} />
      {alert.hidden > 0 && <p className="muted">{t('drift.cases.hidden', { count: alert.hidden })}</p>}
      <h4 className="drift-h4">{t('drift.decide.title')}</h4>
      {!view.canDecide ? (
        <p className="muted">{t('drift.readOnly')}</p>
      ) : choice !== null ? (
        <Confirm choice={choice} alert={alert} version={version} busy={busy} error={error} onConfirm={confirm} onCancel={cancel} onReload={onReload} />
      ) : (
        <ul className="drift-actions">
          {actions.map((a) => (
            <li key={a.choice}>
              <button type="button" className="button" ref={(el) => void (buttons.current[a.choice] = el)} aria-describedby={ids[a.choice]} onClick={() => setChoice(a.choice)}>{a.label}</button>
              <p id={ids[a.choice]} className="muted">{a.help}</p>
            </li>
          ))}
        </ul>
      )}
    </article>
  );
}

/**
 * The empty block's body. With decided alerts on this version, "no change reached the threshold" would
 * be false (a reconfirmed 6 of 10 did): say only how many followed, and point to Resolved.
 */
function emptyBody(view: DriftListView & { versionN: number }): string {
  const r = view.rate;
  if (r === null || r.checked === 0) return t('drift.empty.noneChecked', { version: view.versionN });
  if (view.resolved.length > 0) return t('drift.empty.bodyDecided', { checked: r.checked, followed: r.conforming, version: view.versionN });
  return t('drift.empty.body', { checked: r.checked, followed: r.conforming, version: view.versionN });
}

function Rate({ view }: { view: DriftListView & { versionN: number } }) {
  const r = view.rate;
  if (r === null || r.checked === 0) return null;
  return <p className="drift-rate">{t('drift.rate', { conforming: r.conforming, checked: r.checked, version: view.versionN })}</p>;
}

const OUTCOME: Readonly<Record<ResolvedView['resolution'], MessageKey>> = { reconfirmed: 'drift.resolved.reconfirmed', revised: 'drift.resolved.revised', exception: 'drift.resolved.exception' };

/** Decided alerts on this version: title, outcome badge, and who (as a role) decided when (viewer's time zone). */
function Resolved({ items, version, timeZone }: { items: readonly ResolvedView[]; version: number; timeZone: string | undefined }) {
  const date = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', ...(timeZone === undefined ? {} : { timeZone }) });
  return (
    <>
      <h3 className="drift-h3">{t('drift.list.resolved', { count: items.length })}</h3>
      <ul className="drift-resolved">
        {items.map((r) => {
          const step = stepOf({ ...r, deviationKey: r.id });
          return (
            <li key={r.id}>
              <span className="drift-resolved-title">{t(TITLE[r.kind], { step, status: step })}</span>{' '}
              <span className={r.resolution === 'exception' ? 'badge badge-neutral' : 'badge badge-success'}><span className="badge-icon" aria-hidden="true" />{t(r.resolution === 'exception' ? 'status.exception' : 'status.alertResolved')}</span>
              <span className="muted drift-outcome">{t(OUTCOME[r.resolution], { role: t(r.role === 'owner' ? 'common.roleOwner' : 'common.roleAdmin'), date: date.format(r.at), next: version + 1 })}</span>
            </li>
          );
        })}
      </ul>
    </>
  );
}

export interface DriftCardProps {
  readonly api: DriftApi;
  readonly procedureId: string;
  /** "Revise to vN+1" started a run: open its draft. */
  readonly onRevised: (runId: string) => void;
  /** "Find the procedure again" after a workflow change (owner or admin). */
  readonly onFindAgain?: () => void;
  readonly timeZone?: string;
}

/** The drift section on an approved procedure. Renders nothing before v1 or without access. */
export function DriftCard({ api, procedureId, onRevised, onFindAgain, timeZone }: DriftCardProps) {
  const [load, reload] = useDrift(api, procedureId);
  const [flag, setFlag] = useState('');
  let body;
  if (load.kind === 'notFound' || (load.kind === 'ready' && load.view.versionN === null)) return null;
  if (load.kind === 'loading') {
    body = (
      <div aria-busy="true" className="drift-skeleton">
        <div className="skeleton skeleton-title" />
        <div className="skeleton" />
        <div className="skeleton skeleton-short" />
      </div>
    );
  } else if (load.kind === 'error') {
    body = (
      <div className="message message-danger" role="alert">
        <h3><span className="status-icon status-icon-error" aria-hidden="true" />{t('drift.error.title')}</h3>
        <p>{t('drift.error.body')}</p>
        <p className="actions"><button type="button" className="button" onClick={reload}>{t('common.retry')}</button></p>
      </div>
    );
  } else {
    const view = load.view as DriftListView & { versionN: number };
    const r = view.rate;
    body = (
      <>
        {view.workflowChange !== null && <WorkflowBanner change={view.workflowChange} version={view.versionN} canDecide={view.canDecide} onFindAgain={onFindAgain} openIssue={(k) => api.openIssue(k)} />}
        {view.alerts.length === 0 ? (
          <div className="message message-neutral empty-block">
            <h3 className="drift-h3">{t(view.resolved.length > 0 ? 'drift.empty.titleDecided' : 'drift.empty.title')}</h3>
            <p>{emptyBody(view)}</p>
          </div>
        ) : (
          <>
            <Rate view={view} />
            {view.alerts.map((a) => <AlertCard key={a.id} alert={a} view={view} api={api} onDecided={(f) => (setFlag(f), reload())} onRevised={onRevised} onReload={reload} />)}
          </>
        )}
        {view.resolved.length > 0 && <Resolved items={view.resolved} version={view.versionN} timeZone={timeZone} />}
      </>
    );
  }
  return (
    <section className="drift-section" aria-labelledby="drift-title">
      <h2 id="drift-title" className="section-title">{t('drift.section')}</h2>
      <p className="visually-hidden" role="status">{flag}</p>
      {flag !== '' && <p className="message message-success">{flag}</p>}
      {body}
    </section>
  );
}
