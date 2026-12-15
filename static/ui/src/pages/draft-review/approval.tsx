import { useCallback, useEffect, useMemo, useState } from 'react';
import { isNotFound, type Api } from '../../api';
import { t } from '../../i18n/t';
import type { ProcedureView, ReviewEdits } from './procedureTypes';
import type { Review } from './review';

/** The run's procedure (owner, base version, the viewer's role); `null` while loading or unavailable. */
export function useProcedure(api: Api, runId: string, enabled: boolean): { proc: ProcedureView | null; reload: () => void } {
  const [proc, setProc] = useState<ProcedureView | null>(null);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (!enabled) return undefined;
    let live = true;
    api.procedure(runId).then(
      (r) => live && setProc(isNotFound(r) ? null : r),
      () => live && setProc(null),
    );
    return () => {
      live = false;
    };
  }, [api, runId, enabled, tick]);
  return { proc, reload: useCallback(() => setTick((n) => n + 1), []) };
}

/** Review edits in client state (M2-08: no draft-edit table); sent with approve. */
export function useReview(enabled: boolean): { review: Review | null; edits: ReviewEdits; count: number } {
  const [wording, setWording] = useState<Record<string, string>>({});
  const [rejected, setRejected] = useState<string[]>([]);
  const onWording = useCallback((key: string, text: string | null) => {
    setWording((w) => {
      const next = { ...w };
      if (text === null) delete next[key];
      else next[key] = text;
      return next;
    });
  }, []);
  const onToggle = useCallback((key: string) => setRejected((r) => (r.includes(key) ? r.filter((k) => k !== key) : [...r, key])), []);
  const edits = useMemo(() => ({ wording, rejected }), [wording, rejected]);
  const review = useMemo(() => (enabled ? { wording, rejected, onWording, onToggle } : null), [enabled, wording, rejected, onWording, onToggle]);
  return { review, edits, count: Object.keys(wording).length + rejected.length };
}

/** Sticky at the bottom of the page for the owner or a project admin. */
/** `pending`: suggestions from comments not yet accepted or dismissed (components.md §13; short form at 375). */
export function ApproveBar({ next, changes, pending = 0, onApprove }: { next: number; changes: number; pending?: number; onApprove: () => void }) {
  return (
    <div id="approve-bar" className="approve-bar" role="region" aria-label={t('draft.approveBarAria')} tabIndex={-1}>
      <span className="muted">
        {changes > 0 ? t('draft.edits', { count: changes }) : ''}
        {pending > 0 && (
          <span className="approve-pending" aria-live="polite">
            <span className="approve-pending-long">{t('accept.pendingCount', { count: pending })}</span>
            <span className="approve-pending-short" aria-hidden="true">{t('accept.pendingCountShort', { count: pending })}</span>
          </span>
        )}
      </span>
      <button type="button" className="button button-primary" onClick={onApprove}>{t('draft.approve', { version: next })}</button>
    </div>
  );
}

/** Shown after an approval; announced politely, with a way to the history. */
export function ApprovedNotice({ n, onHistory }: { n: number; onHistory: () => void }) {
  return (
    <div className="message message-success" role="status">
      <h2>{t('approve.success.title', { version: n })}</h2>
      <p>{t('approve.success.body', { version: n })}</p>
      <p className="actions"><button type="button" className="button" onClick={onHistory}>{t('approve.success.history')}</button></p>
    </div>
  );
}
