import { useRef, useState, type RefObject } from 'react';
import { isNotFound, type Api, type RunState } from '../../api';
import type { ProcedureView } from './procedureTypes';
import { t } from '../../i18n/t';
import { Exceptions } from './Exceptions';
import { POLL_MS, screenOf, stageLines, stageNumber, type DraftVM, type Screen } from './model';
import { StepList } from './StepList';
import { useRun, type RunView } from './useRun';
import { ApproveBar, useProcedure, useReview } from './approval';
import { ApproveDialog } from './ApproveDialog';
import { actorText } from './dialog';
import { OwnerPicker } from './OwnerPicker';
import type { Review } from './review';
import { VersionHistory } from './VersionHistory';
import { DriftCard } from '../../screens/procedure/drift/DriftCard';
import { SopPanel } from '../../screens/procedure/sop/SopPanel';
import { McpSetup } from './McpSetup';
import { AcceptedList } from './Accepted';
import { SkillMdDownload } from './SkillMdDownload';
import { ApprovedVersionBody, ApprovedVersionMeta } from './ApprovedVersion';
import { versionLabels } from './version';
import { SuggestionsSection, type SuggestionsSummary } from '../../screens/draft/suggestions/SuggestionsSection';
import { Badge, Glyph } from '../../components/Icon';
import { KillSwitchBanner } from '../../components/KillSwitchBanner';
import { Notice, type Tone } from '../../components/Message';
import { Skeleton } from '../../components/Skeleton';
import { FlagHost, useFlag } from '../../components/Flag';

/**
 * Draft review (docs/design/screens/draft-review.md), M2-07: run progress, then the draft with the
 * evidence behind every count, its splits, exceptions and outliers, or the state that replaces it.
 * The SOP rail (M3-02) and the approve bar (M2-08) attach here later.
 */
export interface DraftReviewProps {
  readonly api: Api;
  readonly runId: string;
  readonly workType: string;
  readonly issueTypeId: string;
  /** Owner or admin: may start a new run. */
  readonly canStart: boolean;
  readonly onBack: () => void;
  readonly onRestart: (runId: string) => void;
  /** The viewer's locale for numbers and dates. */
  readonly locale?: string;
  /** The admin kill switch, from the project page's payload: shows the global banner (M4-07). */
  readonly paused?: boolean;
}

interface Action {
  readonly label: string;
  readonly onClick: () => void;
}

function Block({ tone, title, body, meta, action, centred = false }: { tone: Tone; title: string; body?: readonly string[]; meta?: string; action?: Action; centred?: boolean }) {
  return (
    <Notice tone={tone} {...(centred ? { className: 'message-empty' } : {})}>
      <h2>{title}</h2>
      {body?.map((b) => <p key={b}>{b}</p>)}
      {meta !== undefined && <p className="muted">{meta}</p>}
      {action !== undefined && (
        <p className="actions"><button type="button" className="button button-primary" onClick={action.onClick}>{action.label}</button></p>
      )}
    </Notice>
  );
}

const STAGES = ['run.stage.collectingStart', 'run.stage.mining', 'run.stage.labelling'] as const;

/** Three-stage progress: the current stage marked, the rest listed, announced politely. */
function Progress({ state, casesN }: { state: RunState; casesN: number | null }) {
  const current = stageNumber(state);
  const [line, ...detail] = stageLines(state, casesN);
  return (
    <div className="progress" role="status" aria-label={t('run.trackerAria')}>
      <ol className="stages" aria-hidden="true">
        {STAGES.map((key, i) => (
          <li key={key} className={i + 1 < current ? 'stage stage-done' : i + 1 === current ? 'stage stage-current' : 'stage'}>
            {i + 1 < current && <Glyph name="check-circle" />}
            {t(key)}
          </li>
        ))}
      </ol>
      <div className="progress-bar" aria-hidden="true"><span /></div>
      <p className="progress-text">{line}</p>
      {detail.map((d) => <p key={d} className="muted">{d}</p>)}
      <p className="muted">{t('draft.run.note')}</p>
    </div>
  );
}

function Loading() {
  return (
    <div aria-busy="true" className="path-skeleton">
      <Skeleton shape="line" lines={[40]} />
      <Skeleton shape="step" lines={[100, 100, 100, 100, 100]} />
    </div>
  );
}

type OnSuggestions = (s: SuggestionsSummary) => void;

/** Step key → the label the step shows on this page (LLM wording, else the Jira name), branch steps included. */
const stepLabels = (view: DraftVM): Map<string, string> =>
  new Map(view.rows.flatMap((r) => [[r.key, r.llm ?? r.name] as const, ...r.splits.map((b) => [b.stepKey, b.stepLlm ?? b.stepName] as const)]));

function Draft({ api, runId, view, canStart, restart, review, readOnly, onSuggestions }: { api: Api; runId: string; view: DraftVM; canStart: boolean; restart: () => void; review: Review | null; readOnly: boolean; onSuggestions: OnSuggestions }) {
  return (
    <>
      {view.fallback !== null && <Block tone="information" title={view.fallback.title} body={[view.fallback.body, view.fallback.counts]} />}
      {readOnly && <Notice tone="information"><p>{t('draft.readOnly')}</p></Notice>}
      <section aria-labelledby="steps-title" id="steps">
        <h2 id="steps-title" className="visually-hidden">{t('draft.tab.procedure')}</h2>
        <StepList api={api} runId={runId} runN={view.N} rows={view.rows} review={review} />
      </section>
      <Exceptions api={api} runId={runId} runN={view.N} rework={view.rework} outliers={view.outliers} />
      {api.suggestions !== undefined && <SuggestionsSection api={api.suggestions} runId={runId} editable={review !== null} stepLabels={stepLabels(view)} openIssue={(key) => api.openIssue(key)} onSummary={onSuggestions} />}
      {canStart && (
        <p className="actions"><button type="button" className="button" onClick={restart}>{t('draft.approved.findAgain')}</button></p>
      )}
    </>
  );
}

function Finished({ api, runId, screen, canStart, restart, review, readOnly, onSuggestions }: { api: Api; runId: string; screen: Screen; canStart: boolean; restart: () => void; review: Review | null; readOnly: boolean; onSuggestions: OnSuggestions }) {
  const find = canStart ? { label: t('home.row.find'), onClick: restart } : undefined;
  switch (screen.kind) {
    case 'draft':
      return <Draft api={api} runId={runId} view={screen.view} canStart={canStart} restart={restart} review={review} readOnly={readOnly} onSuggestions={onSuggestions} />;
    case 'empty':
      return <Block tone="neutral" centred title={t('draft.empty.title')} body={[canStart ? t('draft.empty.body') : t('draft.empty.bodyReadOnly')]} {...(find === undefined ? {} : { action: find })} />;
    case 'signal':
      return <Block tone="neutral" title={t('draft.signal.title')} body={[screen.items, screen.activities, t('draft.signal.guidance')]} />;
    case 'no-path':
      return <Block tone="neutral" title={t('draft.noPath.title')} body={[screen.body]} {...(canStart ? { action: { label: t('draft.approved.findAgain'), onClick: restart } } : {})} />;
    case 'failed':
      return (
        <Block tone="danger" title={t('draft.run.failedTitle')} body={[screen.reason]} meta={t('error.runId', { runId })} {...(canStart ? { action: { label: t('draft.run.retry'), onClick: restart } } : {})} />
      );
  }
}

function StatusLozenge({ view }: { view: RunView }) {
  if (view.kind === 'active') return <Badge family="information" icon="refresh">{t('status.running')}</Badge>;
  if (view.kind !== 'done') return null;
  const r = view.draft.result;
  // Empty (no resolved items) and no common path have no status of their own: the block says it.
  if ((r?.kind === 'not-enough-signal' && r.cases === 0) || r?.kind === 'no-dominant-path') return null;
  if (r?.kind === 'not-enough-signal') return <Badge family="neutral" icon="chart-bar">{t('status.notEnoughSignal')}</Badge>;
  if (view.draft.state === 'failed') return <Badge family="danger" icon="error">{t('status.runFailed')}</Badge>;
  return <Badge family="information" icon="edit">{t('status.draft')}</Badge>;
}

function Meta({ view, comments }: { view: DraftVM; comments: boolean }) {
  return (
    <div className="draft-meta">
      <p>{view.found}</p>
      {view.range !== null && <p>{view.range}</p>}
      <p>{view.labelSource}</p>
      <p className="honesty">{t(comments ? 'draft.meta.honestyComments' : 'draft.meta.honesty')}</p>
      {view.sample && <p className="muted">{t('common.sampleData.note')}</p>}
    </div>
  );
}

function Header({ workType, view, approved, proc, api, onHistory, reloadProc, h1 }: { workType: string; view: RunView; approved: number | null; proc: ProcedureView | null; api: Api; onHistory: () => void; reloadProc: () => void; h1: RefObject<HTMLHeadingElement> }) {
  const current = approved ?? proc?.current ?? null;
  const sample = view.kind === 'done' ? view.draft.isSample : proc?.isSample === true;
  return (
    <>
      <h1 className="page-title" dir="auto" ref={h1} tabIndex={-1}>{workType}</h1>
      <p className="badges">
        {current !== null ? <Badge family="success" icon="check-circle">{t('status.approved', { version: current })}</Badge> : <StatusLozenge view={view} />}
        {sample && <Badge family="neutral" icon="clipboard">{t('common.sampleData')}</Badge>}
      </p>
      {proc !== null && (
        <div className="procedure-bar">
          <OwnerPicker api={api} procedureId={proc.procedureId} owner={proc.owner} canAssign={proc.viewer.canAssign} onSaved={reloadProc} />
          <button type="button" className="button" onClick={onHistory}>{t('history.open')}</button>
          {current !== null && api.skillMd !== undefined && <SkillMdDownload api={{ skillMd: (id) => api.skillMd?.(id) ?? Promise.resolve({ ok: false, error: 'not_found' }) }} procedureId={proc.procedureId} version={current} onNone={reloadProc} />}
        </div>
      )}
    </>
  );
}

export function DraftReview({ api, runId, workType, issueTypeId, canStart, onBack, onRestart, locale = navigator.language, paused = false }: DraftReviewProps) {
  // The procedure first: with a current version approved from this run, the page renders that stored
  // version and never reads the run's draft (M4-09); otherwise the run and its draft load as before.
  const { proc, settled, reload: reloadProc } = useProcedure(api, runId, true);
  const version = proc !== null && proc.currentRunId === runId && proc.current !== null ? (proc.version ?? null) : null;
  const { view, retry } = useRun(api, runId, POLL_MS, settled && version === null);
  const restart = (): void => {
    api.startDiscovery(issueTypeId).then((res) => (!isNotFound(res) && res.state === 'started' ? onRestart(res.runId) : retry()), retry);
  };
  const screen = view.kind === 'done' && version === null ? screenOf(view.draft, locale) : null;
  const draft = screen?.kind === 'draft' ? screen.view : null;
  const [mode, setMode] = useState<'draft' | 'history'>('draft');
  const [dialog, setDialog] = useState(false);
  const [approved, setApproved] = useState<number | null>(null);
  // An approved run is read-only (draft-review.md, "Approved"): changes become a new version from a new run.
  const approvedHere = approved ?? (proc !== null && proc.currentRunId === runId ? proc.current : null);
  const canApprove = proc?.viewer.canApprove === true;
  const canEdit = canApprove && approvedHere === null;
  const { review, edits, count } = useReview(canEdit);
  const h1 = useRef<HTMLHeadingElement>(null);
  const [sugg, setSugg] = useState<SuggestionsSummary>({ on: false, pending: 0 });
  const [tab, setTab] = useState<'procedure' | 'sop'>('procedure');
  const [gapCount, setGapCount] = useState<number | null>(null);
  const { flag, show: showFlag, dismiss: dismissFlag } = useFlag();
  if (mode === 'history' && proc !== null) {
    return <VersionHistory api={api} procedureId={proc.procedureId} workType={workType} onHome={onBack} retired={proc.retired} canReview={canApprove} locale={locale} onBack={() => setMode('draft')} paused={paused} />;
  }
  let body;
  if (version !== null) body = <ApprovedVersionBody api={api} runId={runId} version={version} canStart={canStart} restart={restart} onSuggestions={setSugg} />;
  else if (view.kind === 'loading') body = <Loading />;
  else if (view.kind === 'error') body = <Block tone="danger" title={t('draft.error.title')} body={[t('draft.error.body')]} action={{ label: t('common.retry'), onClick: retry }} />;
  else if (view.kind === 'not-found') body = <Block tone="neutral" title={t('common.notFound.title')} body={[t('common.notFound.body')]} />;
  else if (view.kind === 'active') body = <Progress state={view.status.state} casesN={view.status.casesN} />;
  else body = <Finished api={api} runId={runId} screen={screen ?? { kind: 'failed', reason: '' }} canStart={canStart} restart={restart} review={review} readOnly={proc !== null ? !canApprove && approvedHere === null : !canStart} onSuggestions={setSugg} />;
  const onApproved = (n: number): void => {
    setDialog(false);
    setApproved(n);
    reloadProc();
    showFlag({ title: t('approve.success.title', { version: n }), body: t('approve.success.body', { version: n }), action: { label: t('approve.success.history'), onClick: () => (dismissFlag(), setMode('history')) } });
    setTimeout(() => h1.current?.focus(), 0);
  };
  const showBar = canEdit && draft !== null && proc !== null;
  const shown = draft !== null || version !== null;
  const sop = api.sop === undefined || proc === null || !shown ? null : { sopApi: api.sop, isSample: view.kind === 'done' ? view.draft.isSample : proc.isSample === true, procedureId: proc.procedureId };
  const casesN = version?.fromCases ?? draft?.N ?? 0;
  return (
    <>
      {/* Full iframe width, outside the page's max-width column (the @atlaskit/banner pattern). */}
      <KillSwitchBanner on={paused} />
    <main className={`page draft-review${sop !== null ? ' has-sop' : ''}`}>
      {shown && <a className="skip-link" href="#steps">{t('draft.skip.path')}</a>}
      {sop !== null && <a className="skip-link" href="#sop" onClick={() => setTab('sop')}>{t('draft.skip.sop')}</a>}
      {showBar && <a className="skip-link" href="#approve-bar">{t('draft.skip.approve')}</a>}
      <nav aria-label={t('draft.breadcrumb.home')} className="back">
        <button type="button" className="link-button" onClick={onBack}>{t('draft.back')}</button>
      </nav>
      <Header workType={workType} view={view} approved={approved} proc={proc} api={api} onHistory={() => setMode('history')} reloadProc={reloadProc} h1={h1} />
      {draft !== null && <Meta view={draft} comments={sugg.on} />}
      {version !== null && <ApprovedVersionMeta version={version} sample={proc?.isSample === true} comments={sugg.on} />}
      {approvedHere !== null && shown && (
        <>
          <p className="approved-meta">{t('draft.approved.meta', { approver: approved !== null ? t(proc?.viewer.role === 'owner' ? 'common.roleOwner' : 'common.roleAdmin') : proc?.currentApproval === null || proc === null ? t('common.roleOwner') : actorText(proc.currentApproval.approver), count: approved !== null && version === null ? casesN : (proc?.currentApproval?.fromCases ?? casesN) })}</p>
          <Notice tone="information"><p>{t(version === null ? 'draft.approved.readOnly' : canApprove ? 'draft.approved.readOnlyVersion' : 'draft.approved.readOnlyViewer', { version: approvedHere })}</p></Notice>
          {proc !== null && <AcceptedList items={proc.currentAccepted ?? []} stepName={(key) => (version !== null ? versionLabels(version) : draft !== null ? stepLabels(draft) : new Map<string, string>()).get(key) ?? key} />}
          {api.drift !== undefined && proc !== null && <DriftCard api={api.drift} procedureId={proc.procedureId} onRevised={onRestart} onFindAgain={restart} />}
          {proc !== null && proc.mcpUrl !== undefined && <McpSetup url={proc.mcpUrl} />}
        </>
      )}
      <p className="visually-hidden" aria-live="polite">{draft !== null ? t('draft.run.doneLive', { count: draft.stepCount }) : ''}</p>
      {sop === null ? (
        body
      ) : (
        <div className="draft-layout">
          <div className="draft-tabs" role="tablist" aria-label={t('draft.tab.label')}>
            <button type="button" role="tab" id="draft-tab-procedure" aria-controls="draft-panel-procedure" aria-selected={tab === 'procedure'} tabIndex={tab === 'procedure' ? 0 : -1} className="draft-tab" onClick={() => setTab('procedure')} onKeyDown={(e) => (e.key === 'ArrowRight' || e.key === 'ArrowLeft') && (setTab('sop'), document.getElementById('draft-tab-sop')?.focus())}>{t('draft.tab.procedure')}</button>
            <button type="button" role="tab" id="draft-tab-sop" aria-controls="draft-panel-sop" aria-selected={tab === 'sop'} tabIndex={tab === 'sop' ? 0 : -1} className="draft-tab" onClick={() => setTab('sop')} onKeyDown={(e) => (e.key === 'ArrowRight' || e.key === 'ArrowLeft') && (setTab('procedure'), document.getElementById('draft-tab-procedure')?.focus())}>{gapCount === null ? t('draft.tab.sop') : t('draft.tab.sopCount', { count: gapCount })}</button>
          </div>
          <div id="draft-panel-procedure" role="tabpanel" aria-labelledby="draft-tab-procedure" className={`draft-main${tab === 'sop' ? ' tab-hidden' : ''}`}>{body}</div>
          <section id="draft-panel-sop" role="tabpanel" aria-labelledby="draft-tab-sop" className={`sop-rail${tab === 'procedure' ? ' tab-hidden' : ''}`}>
            <SopPanel api={api} sop={sop.sopApi} procedureId={sop.procedureId} runId={runId} isSample={sop.isSample} onGapCount={setGapCount} />
          </section>
        </div>
      )}
      {showBar && proc !== null && <ApproveBar next={proc.baseN + 1} changes={count} pending={sugg.pending} onApprove={() => setDialog(true)} />}
      <FlagHost flag={flag} onDismiss={dismissFlag} />
      {dialog && proc !== null && (
        <ApproveDialog api={api} runId={runId} baseN={proc.baseN} edits={edits} role={proc.viewer.role === 'owner' ? 'owner' : 'admin'} onClose={() => setDialog(false)} onApproved={onApproved} onReload={() => (setDialog(false), reloadProc())} onHistory={() => (setDialog(false), setMode('history'))} />
      )}
    </main>
    </>
  );
}
