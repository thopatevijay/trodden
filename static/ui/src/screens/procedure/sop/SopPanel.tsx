import { useCallback, useEffect, useRef, useState } from 'react';
import { isNotFound, type Api } from '../../../api';
import { cancelAndReturn, trapKeys } from '../../../components/focus';
import { t, type MessageKey } from '../../../i18n/t';
import { GapSummary } from './GapSummary';
import { MappingRow } from './MappingRow';
import { SopInput } from './SopInput';
import type { Decision, SopApi, SopView } from './sopApi';

/**
 * The SOP comparison on the procedure page (M3-02, draft-review.md "SOP" states, ADR-0022): paste or
 * pick a file → the server maps each sentence (polled every 2 s) → the owner confirms, rejects or
 * changes each match **one at a time** → the gap summary, counted by the server over confirmed
 * matches only. The SOP text is shown as plain text everywhere.
 */
export const POLL_MS = 2_000;
const LLM_OFF = new Set(['kill_switch', 'cap_reached']);

type Load = { kind: 'loading' } | { kind: 'error' } | { kind: 'notFound' } | { kind: 'ready'; view: SopView };

export interface SopPanelProps {
  readonly api: Api;
  readonly sop: SopApi;
  readonly procedureId: string;
  /** The run behind the procedure: for the practised-not-written steps' evidence. */
  readonly runId: string;
  readonly isSample: boolean;
  /** The gap count for the tab label (768/375), once compared. */
  readonly onGapCount?: (count: number | null) => void;
}

function useSop(sop: SopApi, procedureId: string): [Load, (v?: SopView) => void] {
  const [load, setLoad] = useState<Load>({ kind: 'loading' });
  const reload = useCallback(
    (v?: SopView) => {
      if (v !== undefined) return setLoad({ kind: 'ready', view: v });
      sop.get(procedureId).then((r) => setLoad(isNotFound(r) ? { kind: 'notFound' } : { kind: 'ready', view: r }), () => setLoad({ kind: 'error' }));
    },
    [sop, procedureId],
  );
  useEffect(() => reload(), [reload]);
  return [load, reload];
}

/** While mapping, poll `sop.status` every 2 s; announce and reload the view when it is done. */
function usePoll(load: Load, sop: SopApi, procedureId: string, reload: () => void, announce: (text: string) => void): void {
  const mapping = load.kind === 'ready' && load.view.state === 'mapping';
  useEffect(() => {
    if (!mapping) return undefined;
    const timer = setInterval(() => {
      sop.status(procedureId).then((s) => {
        if (isNotFound(s) || s.state === 'mapping') return;
        if (s.state === 'mapped') announce(t('sop.live.mapped', { count: s.sentences }));
        reload();
      }, () => undefined);
    }, POLL_MS);
    return () => clearInterval(timer);
  }, [mapping, sop, procedureId, reload, announce]);
}

/** Asks before replacing the pasted SOP: focus moves in, Tab stays inside, Esc and Cancel return to "Replace". */
function ReplaceConfirm({ onReplace, onCancel }: { onReplace: () => void; onCancel: () => void }) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => heading.current?.focus(), []);
  return (
    <div className="message message-warning confirm" role="alertdialog" aria-labelledby="sop-replace-title" aria-describedby="sop-replace-body" onKeyDown={(e) => trapKeys(e, onCancel)}>
      <h3 id="sop-replace-title" className="sop-h3" ref={heading} tabIndex={-1}>{t('sop.replace.confirmTitle')}</h3>
      <p id="sop-replace-body">{t('sop.replace.confirmBody')}</p>
      <p className="actions">
        <button type="button" className="button button-primary" onClick={onReplace}>{t('sop.replace.confirmAction')}</button>
        <button type="button" className="button" onClick={onCancel}>{t('common.cancel')}</button>
      </p>
    </div>
  );
}

export function SopPanel({ api, sop, procedureId, runId, isSample, onGapCount }: SopPanelProps) {
  const [load, reload] = useSop(sop, procedureId);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<MessageKey | null>(null);
  const [replacing, setReplacing] = useState<'idle' | 'confirm' | 'input'>('idle');
  const [live, setLive] = useState('');
  const [fallbackReason, setFallbackReason] = useState<string | null>(null);
  const rows = useRef(new Map<number, HTMLLIElement | null>());
  const focusRow = useRef<number | null>(null);
  usePoll(load, sop, procedureId, reload, setLive);
  const view = load.kind === 'ready' ? load.view : null;
  const decided = view?.sentences.some((s) => s.decision !== null) ?? false;
  const gapCount = view?.gaps === null || view === null || view.state !== 'mapped' || !decided ? null : view.gaps.practisedNotWritten.length + view.gaps.writtenNeverPractised.length + view.gaps.couldntMatch.length;
  useEffect(() => onGapCount?.(gapCount), [gapCount, onGapCount]);
  useEffect(() => {
    if (view?.state !== 'mapped') return;
    sop.status(procedureId).then((s) => !isNotFound(s) && s.state !== 'none' && setFallbackReason(s.source === 'fallback' ? s.reason : null), () => undefined);
  }, [view?.state, view?.rev, sop, procedureId]);
  useEffect(() => {
    if (focusRow.current === null) return;
    rows.current.get(focusRow.current)?.focus();
    focusRow.current = null;
  });
  const compare = (text: string): void => {
    setBusy(true);
    setError(null);
    sop
      .save(procedureId, text)
      .then((r) => {
        if (isNotFound(r)) return reload();
        if (!r.ok) return setError('sop.error.save');
        setReplacing('idle');
        reload();
      }, () => setError('sop.error.save'))
      .finally(() => setBusy(false));
  };
  const decide = (idx: number, d: Decision): void => {
    if (view === null || view.rev === null) return;
    setBusy(true);
    setError(null);
    sop
      .decide(procedureId, view.rev, idx, d)
      .then((r) => {
        if (isNotFound(r)) return reload();
        if (!r.ok) return setError(r.reason === 'stale_rev' ? 'sop.error.stale' : 'sop.error.decide');
        focusRow.current = idx;
        setLive(t('sop.live.decided'));
        reload(r);
      }, () => setError('sop.error.decide'))
      .finally(() => setBusy(false));
  };
  let body;
  if (load.kind === 'notFound') return null;
  if (load.kind === 'loading') {
    body = (
      <div aria-busy="true">
        <div className="skeleton skeleton-title" />
        <div className="skeleton" />
        <div className="skeleton skeleton-short" />
      </div>
    );
  } else if (load.kind === 'error') {
    body = (
      <div className="message message-danger" role="alert">
        <h3><span className="status-icon status-icon-error" aria-hidden="true" />{t('sop.error.load.title')}</h3>
        <p>{t('sop.error.load.body')}</p>
        <p className="actions"><button type="button" className="button" onClick={() => reload()}>{t('common.retry')}</button></p>
      </div>
    );
  } else if (load.view.state === 'none' || replacing === 'input') {
    body = (
      <>
        {load.view.state === 'none' && (
          <>
            <h3 className="sop-h3">{t('sop.empty.title')}</h3>
            <p>{t('sop.empty.body')}</p>
          </>
        )}
        {load.view.canDecide ? <SopInput isSample={isSample} busy={busy} onCompare={compare} onCancel={replacing === 'input' ? () => setReplacing('idle') : undefined} /> : <p className="muted">{t('sop.readOnly')}</p>}
      </>
    );
  } else if (load.view.state === 'mapping') {
    body = (
      <div aria-busy="true">
        <p className="sop-comparing" role="status">{t('sop.comparing')}</p>
        <div className="skeleton" />
        <div className="skeleton skeleton-short" />
      </div>
    );
  } else {
    const v = load.view;
    const off = fallbackReason !== null && LLM_OFF.has(fallbackReason);
    const noProposals = v.sentences.every((s) => s.proposal === null || s.proposal.kind === 'none');
    body = (
      <>
        <p className="sop-collapsed">
          <span>{t('sop.paste.collapsed', { count: v.sentences.length })}</span>
          {v.canDecide && replacing === 'idle' && <button type="button" className="link-button" data-return-focus="sop-replace" onClick={() => setReplacing('confirm')}>{t('sop.paste.replace')}</button>}
        </p>
        {replacing === 'confirm' && <ReplaceConfirm onReplace={() => setReplacing('input')} onCancel={cancelAndReturn('sop-replace', () => setReplacing('idle'))} />}
        {fallbackReason !== null && (
          <div className={`message ${off ? 'message-neutral' : 'message-warning'}`} role="status">
            <h3 className="sop-h3">{t(off ? 'sop.banner.llmOff.title' : 'sop.error.mapping.title')}</h3>
            {off && <p>{t(fallbackReason === 'cap_reached' ? 'sop.banner.cap' : 'sop.banner.paused')}</p>}
            <p>{t(off ? 'sop.banner.llmOff.body' : 'sop.error.mapping.body')}</p>
          </div>
        )}
        {v.gaps !== null && (decided ? <GapSummary gaps={v.gaps} view={v} api={api} runId={runId} /> : v.canDecide && <p className="message message-information">{t(noProposals ? 'sop.gaps.notYetManual' : 'sop.gaps.notYet')}</p>)}
        <h3 className="sop-h3">{t('sop.list.title')}</h3>
        {!v.canDecide ? <p className="muted">{t('sop.readOnly')}</p> : !noProposals && <p className="muted">{t('sop.list.help')}</p>}
        <ol className="sop-rows">
          {v.sentences.map((s) => (
            <MappingRow key={`${v.rev ?? 0}-${s.idx}`} ref={(el) => void rows.current.set(s.idx, el)} sentence={s} view={v} busy={busy} onDecide={(d) => decide(s.idx, d)} />
          ))}
        </ol>
      </>
    );
  }
  return (
    <section id="sop" className="sop-panel" aria-labelledby="sop-title">
      <h2 id="sop-title" className="section-title">{t('sop.title')}</h2>
      {error !== null && <p className="message message-danger" role="alert">{t(error)}</p>}
      {body}
      <p className="visually-hidden" aria-live="polite">{live}</p>
    </section>
  );
}

