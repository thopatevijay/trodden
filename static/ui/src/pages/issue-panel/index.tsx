import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { isNotFound } from '../../api';
import { Message, Notice } from '../../components/Message';
import { Badge as StatusPill, Glyph } from '../../components/Icon';
import { Skeleton } from '../../components/Skeleton';
import { t } from '../../i18n/t';
import { AgentReadLine } from './AgentReadLine';
import { DriftLine } from './DriftLine';
import { OwnerDecidesMark, SplitOptions, SplitOthers } from './OwnerDecides';
import { StepProgress, stepName } from './StepProgress';
import type { Because, PanelApi, PanelSplit, PanelStep, PanelView } from './types';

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
  // Refresh when Jira reports the issue changed (a transition moves "Now"); one read per change.
  useEffect(() => api.onIssueChanged?.(() => setAttempt((n) => n + 1)), [api]);
  return [load, useCallback(() => setAttempt((n) => n + 1), [])];
}

function Badge({ view }: { view: PanelView }) {
  if (view.versionN === null) return <StatusPill family="neutral" icon="cross-circle">{t('status.noApproved')}</StatusPill>;
  if (view.position?.unknownActivity !== undefined) return <StatusPill family="neutral" icon="data-flow">{t('status.workflowChanged', { version: view.versionN })}</StatusPill>;
  return <StatusPill family="success" icon="check-circle">{t('status.approved', { version: view.versionN })}</StatusPill>;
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
      {step.ownerDecides && <p className="ip-decides"><OwnerDecidesMark /></p>}
      <p className="ip-next">
        {stepName(step)} <span className="badge badge-neutral ip-evidence"><Glyph name="chart-bar" />{t('evidence.badgeLong', { n: step.support.n, total: step.support.N })}</span>
      </p>
      {(step.because ?? []).map((b) => <p key={`${b.field}-${b.op}`} className="ip-because">{becauseText(b)}</p>)}
    </div>
  );
}

/** An untaken owner-decides split: one "Owner decides" header over every option. No because line. */
function Split({ split }: { split: PanelSplit }) {
  return (
    <div className="ip-next-block">
      <p className="ip-decides"><OwnerDecidesMark /></p>
      <p className="ip-decides-body">{t('path.branch.ownerDecidesBody')}</p>
      <SplitOptions split={split} />
      <SplitOthers split={split} />
    </div>
  );
}

/** Now / Next for an item on the approved path; "workflow changed" when its status isn't in the version. */
function Where({ view, version }: { view: PanelView; version: number }) {
  const pos = view.position;
  if (pos === null) return null;
  if (pos.unknownActivity !== undefined) {
    const status = view.status.name ?? t('issuePanel.step.unnamed', { id: view.status.id });
    // The status name is marked (emphasis), so the reader sees which status the version lacks.
    const [before = '', after = ''] = t('issuePanel.unknown.body', { status: '\u0000', version }).split('\u0000');
    return <p className="ip-body">{before}<strong dir="auto">{status}</strong>{after}</p>;
  }
  // Next is the next applicable step, as check-case says; muted and owner-decides rows are not "next".
  const current = view.steps.find((s) => s.key === pos.current);
  const nextKey = current === undefined ? pos.applicable[0] : pos.applicable[pos.applicable.indexOf(current.key) + 1];
  const next = view.steps.find((s) => s.key === nextKey);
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
          <Skeleton shape="line" lines={[40, 70, 55]} />
          {/* A screen-reader caption from the start; the visible one at 2 s (issue-panel.md, Loading). */}
          <p className={load.slow ? 'ip-muted' : 'visually-hidden'} role="status">{load.slow ? t('common.loading.slow') : t('issuePanel.loading')}</p>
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
            {view.killSwitch === true && <Notice tone="information" className="ip-paused"><p>{t('issuePanel.paused')}</p></Notice>}
            <h3 id="ip-agents" className="ip-h3">{t('issuePanel.agents')}</h3>
            {view.readsError ? (
              <>
                <p className="ip-body ip-error-line"><Glyph name="error" />{t('issuePanel.reads.error')}</p>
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
