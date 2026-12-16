import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { isNotFound } from '../../api';
import { Message } from '../../components/Message';
import { t } from '../../i18n/t';
import { AgentReadLine } from './AgentReadLine';
import { DriftLine } from './DriftLine';
import { StepProgress, stepName } from './StepProgress';
import type { Because, PanelApi, PanelStep, PanelView } from './types';

/** Loading budget (docs/design/screens/issue-panel.md): a caption at 2 s, the error state at 8 s. */
export const SLOW_MS = 2_000;
export const TIMEOUT_MS = 8_000;

type Load = { kind: 'loading'; slow: boolean } | { kind: 'error' } | { kind: 'notFound' } | { kind: 'ready'; view: PanelView };

function useLoad(api: PanelApi): [Load, () => void] {
  const [load, setLoad] = useState<Load>({ kind: 'loading', slow: false });
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let live = true;
    setLoad({ kind: 'loading', slow: false });
    const slow = setTimeout(() => live && setLoad({ kind: 'loading', slow: true }), SLOW_MS);
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error('timeout')), TIMEOUT_MS);
    });
    Promise.race([api.get(), timeout])
      .then((r) => live && setLoad(isNotFound(r) ? { kind: 'notFound' } : { kind: 'ready', view: r }))
      .catch(() => live && setLoad({ kind: 'error' }))
      .finally(() => {
        clearTimeout(slow);
        clearTimeout(timer);
      });
    return () => {
      live = false;
      clearTimeout(slow);
      clearTimeout(timer);
    };
  }, [api, attempt]);
  return [load, useCallback(() => setAttempt((n) => n + 1), [])];
}

function Badge({ view }: { view: PanelView }) {
  if (view.versionN === null) return <span className="badge badge-neutral"><span className="badge-icon" aria-hidden="true" />{t('status.noApproved')}</span>;
  if (view.position?.unknownActivity !== undefined) return <span className="badge badge-neutral"><span className="badge-icon badge-icon-flow" aria-hidden="true" />{t('status.workflowChanged', { version: view.versionN })}</span>;
  return <span className="badge badge-success"><span className="badge-icon" aria-hidden="true" />{t('status.approved', { version: view.versionN })}</span>;
}

const OPERATOR: Readonly<Record<Because['op'], string>> = { gt: '>', gte: '≥', lt: '<', lte: '≤', eq: '=', in: '∈' };

/** "Because Amount is 720 (> 500 USD)": why a rule step applies to this item, from its own field values. */
function becauseText(b: Because): string {
  return b.threshold === null ? t('issuePanel.next.becauseIs', { field: b.field, value: b.value }) : t('issuePanel.next.because', { field: b.field, value: b.value, operator: OPERATOR[b.op], threshold: b.threshold });
}

/** The next step: its name, its evidence count, and why it applies (a rule) or that the owner decides. */
function Next({ step }: { step: PanelStep }) {
  return (
    <div className="ip-next-block">
      {step.ownerDecides && <p className="ip-decides"><span className="ip-decides-icon" aria-hidden="true">?</span>{t('path.branch.ownerDecides')}</p>}
      <p className="ip-next">
        {stepName(step)} <span className="badge badge-neutral ip-evidence">{t('evidence.badgeLong', { n: step.support.n, total: step.support.N })}</span>
      </p>
      {(step.because ?? []).map((b) => <p key={`${b.field}-${b.op}`} className="ip-because">{becauseText(b)}</p>)}
    </div>
  );
}

/** The option rows of an owner-decides split: each step with its own "taken of reached" count. */
export function SplitOptions({ split }: { split: NonNullable<PanelView['split']> }) {
  return (
    <ul className="ip-arms">
      {split.options.map((o) => (
        <li key={o.step.key} className="ip-next">
          {stepName(o.step)}
          {o.taken !== null && <> <span className="badge badge-neutral ip-evidence">{t('evidence.badgeLong', { n: o.taken, total: split.reached })}</span></>}
        </li>
      ))}
    </ul>
  );
}

/** An untaken owner-decides split: one "Owner decides" header over every option. No because line. */
function Split({ split }: { split: NonNullable<PanelView['split']> }) {
  return (
    <div className="ip-next-block">
      <p className="ip-decides"><span className="ip-decides-icon" aria-hidden="true">?</span>{t('path.branch.ownerDecides')}</p>
      <SplitOptions split={split} />
    </div>
  );
}

/** Now / Next for an item on the approved path; "workflow changed" when its status isn't in the version. */
function Where({ view, version }: { view: PanelView; version: number }) {
  const pos = view.position;
  if (pos === null) return null;
  if (pos.unknownActivity !== undefined) {
    const status = view.status.name ?? t('issuePanel.step.unnamed', { id: view.status.id });
    return <p className="ip-body">{t('issuePanel.unknown.body', { status, version })}</p>;
  }
  const at = pos.current === undefined ? -1 : view.steps.findIndex((s) => s.key === pos.current);
  const current = view.steps[at];
  const next = view.steps[at + 1];
  return (
    <>
      <h3 className="ip-h3">{current === undefined ? t('issuePanel.notStarted') : t('issuePanel.now', { current: current.number, total: view.stepCount })}</h3>
      {current !== undefined && <p className="ip-current">{stepName(current)}</p>}
      <h3 className="ip-h3">{t('issuePanel.next')}</h3>
      {view.split !== null && current !== undefined ? <Split split={view.split} /> : next === undefined ? <p className="ip-body">{t('issuePanel.next.last')}</p> : <Next step={next} />}
    </>
  );
}

function Main({ view }: { view: PanelView }) {
  if (view.versionN === null && view.retired) {
    return (
      <>
        <h3 className="ip-h3">{t('issuePanel.retired.title')}</h3>
        <p className="ip-body">{t('issuePanel.retired.body')}</p>
      </>
    );
  }
  if (view.versionN === null || view.position === null) {
    return (
      <>
        <h3 className="ip-h3">{t('issuePanel.empty.title')}</h3>
        <p className="ip-body">{t('issuePanel.empty.body')}</p>
      </>
    );
  }
  return (
    <>
      <Where view={view} version={view.versionN} />
      <StepProgress steps={view.steps} position={view.position} version={view.versionN} split={view.split} />
    </>
  );
}

function Shell({ badge, children }: { badge?: ReactNode; children: ReactNode }) {
  return (
    // The iframe is its own document, so it carries its own main landmark; the title stays an h2 because
    // Jira's issue view owns the page's h1 (issue-panel.md, Accessibility).
    <main className="ip" aria-labelledby="ip-title">
      <header className="ip-head">
        <h2 id="ip-title" className="ip-title">{t('issuePanel.title')}</h2>
        {badge}
      </header>
      {children}
    </main>
  );
}

/** The issue panel (M2-12, docs/design/screens/issue-panel.md). It does not poll; Try again reloads. */
export function IssuePanel({ api, timeZone }: { api: PanelApi; timeZone?: string | undefined }) {
  const [load, retry] = useLoad(api);
  if (load.kind === 'loading') {
    return (
      <Shell>
        <div className="ip-loading" aria-busy="true">
          <div className="skeleton" /><div className="skeleton" /><div className="skeleton" />
          <p className="ip-muted" role="status">{load.slow ? t('common.loading.slow') : ''}</p>
        </div>
      </Shell>
    );
  }
  if (load.kind === 'error') return <Shell><Message tone="danger" level={3} title={t('issuePanel.error.title')} body={t('issuePanel.error.body')} action={{ label: t('common.retry'), onClick: retry }} /></Shell>;
  if (load.kind === 'notFound') return <Shell><Message tone="neutral" level={3} title={t('common.notFound.title')} body={t('issuePanel.notFound.body')} /></Shell>;
  const { view } = load;
  return (
    <Shell badge={<span className="ip-badges"><Badge view={view} /><DriftLine view={view} /></span>}>
      <div className="ip-grid">
        <div className="ip-main"><Main view={view} /></div>
        {view.procedureId !== null && (
          <aside className="ip-side" aria-labelledby="ip-agents">
            <h3 id="ip-agents" className="ip-h3">{t('issuePanel.agents')}</h3>
            {view.readsError ? (
              <>
                <p className="ip-body">{t('issuePanel.reads.error')}</p>
                <p className="ip-actions"><button type="button" className="button" onClick={retry}>{t('common.retry')}</button></p>
              </>
            ) : (
              <AgentReadLine read={view.lastAgentRead} timeZone={timeZone} />
            )}
          </aside>
        )}
      </div>
    </Shell>
  );
}
