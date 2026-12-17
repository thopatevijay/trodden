import { useEffect, useId, useRef, useState } from 'react';
import { isNotFound, type Api } from '../../api';
import { t } from '../../i18n/t';
import { trapKeys } from './dialog';
import { Notice } from '../../components/Message';
import { Skeleton } from '../../components/Skeleton';
import { DiffRows } from './VersionHistory';
import { AcceptedChanges, acceptedText } from './Accepted';
import type { ApprovePreview, ReviewEdits } from './procedureTypes';

/**
 * "Approve v{n}?" (docs/design/screens/approve.md). Shows exactly what is approved, from how many
 * cases and by whom, then makes one guarded insert. A newer version approved meanwhile is a stale
 * conflict ("Reload"); a role change since the page loaded is "not authorised". Nothing is approved
 * unless the server says so.
 */
export interface ApproveDialogProps {
  readonly api: Api;
  readonly runId: string;
  /**
   * The version the page was loaded and reviewed against (`procedure.get` baseN). Approve sends this,
   * never the preview's: a tab left open while another approved must get the stale conflict.
   */
  readonly baseN: number;
  readonly edits: ReviewEdits;
  readonly role: 'owner' | 'admin';
  readonly onClose: () => void;
  readonly onApproved: (n: number) => void;
  readonly onReload: () => void;
  /** Opens the full history (approve.changes.more). */
  readonly onHistory?: () => void;
}

type State =
  | { kind: 'loading' }
  | { kind: 'empty' }
  | { kind: 'ready'; preview: ApprovePreview }
  | { kind: 'submitting'; preview: ApprovePreview }
  | { kind: 'conflict'; current: number }
  | { kind: 'forbidden' }
  | { kind: 'error'; preview: ApprovePreview | null };

function usePreview(api: Api, runId: string, baseN: number, edits: ReviewEdits, setState: (s: State) => void): void {
  useEffect(() => {
    let live = true;
    api.preview(runId, edits).then(
      (r) => {
        if (!live) return;
        if (isNotFound(r)) setState({ kind: 'forbidden' });
        else if (r.ok && r.baseN !== baseN) setState({ kind: 'conflict', current: r.baseN });
        else if (r.ok) setState({ kind: 'ready', preview: r });
        else setState(r.reason === 'nothing_to_approve' ? { kind: 'empty' } : { kind: 'error', preview: null });
      },
      () => live && setState({ kind: 'error', preview: null }),
    );
    return () => {
      live = false;
    };
  }, [api, runId, baseN, edits, setState]);
}

/** The version's steps in path order, each owner-accepted comment activity right after its step (ADR-0032). */
function ApproveSteps({ p }: { p: ApprovePreview }) {
  return (
    <div className="approve-steps" tabIndex={0} role="region" aria-label={t('approve.section.what')}>
      <ol className="approve-step-list">
      {p.steps.flatMap((s) => [
        <li key={s.key} className={s.number === null ? 'approve-step approve-step-branch' : 'approve-step'}>
          <span className="approve-step-label">
            <span className="step-number" aria-hidden="true">{s.number ?? ''}</span>
            <span dir="auto">{s.label}</span>
            {s.number === null && <span className="lozenge lozenge-jira">{t('path.branch.title')}</span>}
          </span>
          <span className="count">{t('evidence.badgeLong', { n: s.n, total: s.N })}</span>
        </li>,
        ...(p.accepted ?? []).filter((a) => a.afterStepKey === s.key).map((a) => (
          <li key={`accepted:${s.key}:${a.label}`} className="approve-step approve-step-accepted">
            <span className="approve-step-label">
              <span className="step-number" aria-hidden="true" />
              <span dir="auto">{acceptedText(a)}</span>
            </span>
          </li>
        )),
      ])}
      </ol>
    </div>
  );
}

function Summary({ p, role, onHistory }: { p: ApprovePreview; role: 'owner' | 'admin'; onHistory?: (() => void) | undefined }) {
  const leftOut = p.counts.rejected > 0 ? t('approve.leftOut.excluded', { count: p.counts.rejected }) : t('approve.leftOut.none');
  const acceptedChanges = p.acceptedChanges ?? [];
  return (
    <>
      {(p.changes.length > 0 || acceptedChanges.length > 0) && (
        <section>
          <h3>{t('approve.section.changes', { previous: p.baseN })}</h3>
          {p.changes.length > 0 && <DiffRows rows={p.changes.slice(0, 5)} from={p.baseN} to={p.next} />}
          <AcceptedChanges rows={acceptedChanges} />
          {onHistory !== undefined && <p><button type="button" className="link-button" onClick={onHistory}>{t('approve.changes.more')}</button></p>}
        </section>
      )}
      <section>
        <h3>{t('approve.section.what')}</h3>
        <p id="approve-what">{t('approve.what.summary', { steps: p.counts.steps, splits: p.counts.splits, exceptions: p.counts.exceptions })}</p>
        <ApproveSteps p={p} />
      </section>
      <section>
        <h3>{t('approve.section.evidence')}</h3>
        <p>{t('approve.evidence.body', { count: p.N })}</p>
      </section>
      <section>
        <h3>{t('approve.section.wording')}</h3>
        <p>{t('approve.wording.body', { llm: p.wording.llm, owner: p.wording.owner, jira: p.wording.jira })}</p>
      </section>
      <section>
        <h3>{t('approve.section.leftOut')}</h3>
        <p>{leftOut}</p>
      </section>
      <section>
        <h3>{t('approve.section.approver')}</h3>
        <p>{t(role === 'owner' ? 'approve.approver.owner' : 'approve.approver.admin')}</p>
      </section>
      <section>
        <h3>{t('approve.section.next')}</h3>
        <p>{t('approve.next.agents', { version: p.next })}</p>
        <p>{t('approve.next.watch', { version: p.next })}</p>
        <p>{t('approve.next.immutable')}</p>
      </section>
    </>
  );
}

function Alert({ tone, title, body }: { tone: 'warning' | 'danger'; title: string; body: string }) {
  return (
    <Notice tone={tone} role="alert">
      <h3>{title}</h3>
      <p>{body}</p>
    </Notice>
  );
}

function Body({ state, role, onHistory }: { state: State; role: 'owner' | 'admin'; onHistory?: (() => void) | undefined }) {
  switch (state.kind) {
    case 'loading':
      return (
        <div aria-busy="true">
          <p className="muted" role="status">{t('approve.loading')}</p>
          <Skeleton shape="line" lines={[70, 100, 100, 55]} />
        </div>
      );
    case 'empty':
      return <Alert tone="warning" title={t('approve.empty.title')} body={t('approve.empty.body')} />;
    case 'conflict':
      return <Alert tone="warning" title={t('approve.conflict.title')} body={t('approve.conflict.body', { current: state.current })} />;
    case 'forbidden':
      return <Alert tone="danger" title={t('approve.forbidden.title')} body={t('approve.forbidden.body')} />;
    case 'error':
      return (
        <>
          <Alert tone="danger" title={t('approve.error.title')} body={t('approve.error.body')} />
          {state.preview !== null && <Summary p={state.preview} role={role} onHistory={onHistory} />}
        </>
      );
    default:
      return <Summary p={state.preview} role={role} onHistory={onHistory} />;
  }
}

export function ApproveDialog({ api, runId, baseN, edits, role, onClose, onApproved, onReload, onHistory }: ApproveDialogProps) {
  const titleId = useId();
  const [state, setState] = useState<State>({ kind: 'loading' });
  const body = useRef<HTMLDivElement>(null);
  usePreview(api, runId, baseN, edits, setState);
  useEffect(() => body.current?.focus(), []);
  const preview = state.kind === 'ready' || state.kind === 'submitting' || state.kind === 'error' ? ('preview' in state ? state.preview : null) : null;
  const next = baseN + 1;
  const submit = (p: ApprovePreview): void => {
    setState({ kind: 'submitting', preview: p });
    api.approve(runId, baseN, edits).then(
      (r) => {
        if (isNotFound(r)) setState({ kind: 'forbidden' });
        else if (r.ok) onApproved(r.n);
        else if (r.error === 'STALE_DRAFT') setState({ kind: 'conflict', current: r.current });
        else setState({ kind: 'error', preview: p });
      },
      () => setState({ kind: 'error', preview: p }),
    );
  };
  const submitting = state.kind === 'submitting';
  return (
    <div className="dialog-layer">
      <div className="evidence-backdrop" aria-hidden="true" />
      <div className="dialog approve-dialog" role="dialog" aria-modal="true" aria-labelledby={titleId} aria-describedby="approve-what" onKeyDown={(e) => trapKeys(e, submitting ? null : onClose)}>
        <h2 id={titleId} className="dialog-title">{t('approve.title', { version: next })}</h2>
        <div className="dialog-body" ref={body} tabIndex={-1}>
          <Body state={state} role={role} onHistory={onHistory} />
        </div>
        {/* DOM order is the visual order (Cancel, then the action), so Tab follows what is on screen. While
            the preview loads there is no primary yet (approve.md, Loading). */}
        <div className="dialog-footer">
          <button type="button" className="button" disabled={submitting} onClick={onClose}>
            {state.kind === 'empty' || state.kind === 'forbidden' ? t('common.close') : t('common.cancel')}
          </button>
          {state.kind === 'conflict' ? (
            <button type="button" className="button button-primary" onClick={onReload}>{t('common.reload')}</button>
          ) : state.kind !== 'loading' && preview !== null && state.kind !== 'forbidden' ? (
            <button type="button" className={`button button-primary${submitting ? ' is-loading' : ''}`} aria-disabled={submitting} aria-busy={submitting} onClick={() => !submitting && submit(preview)}>
              {submitting && <span className="spinner" aria-hidden="true" />}
              {submitting ? t('approve.submitting') : t('approve.confirm', { version: next })}
            </button>
          ) : null}
        </div>
      </div>
    </div>
  );
}
