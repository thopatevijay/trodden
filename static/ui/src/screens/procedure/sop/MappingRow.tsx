import { forwardRef, useState } from 'react';
import { Badge } from '../../../components/Icon';
import { t, type MessageKey } from '../../../i18n/t';
import { jiraNameOf, mappingText } from './format';
import { MappingPicker } from './MappingPicker';
import type { Decision, SentenceView, SopView } from './sopApi';

/**
 * One sentence of the SOP (M3-02): its text as plain text (React escapes it; never HTML or markdown),
 * the proposed or confirmed match rendered from the grammar, the server's "k of n", and per-row
 * Confirm / Not a match / Change. There is no bulk control anywhere: every decision is one sentence.
 */
const STATE_KEY: Readonly<Record<NonNullable<SentenceView['decision']>, MessageKey>> = { confirm: 'sop.state.confirmed', reject: 'sop.state.rejected', manual: 'sop.state.manual' };

export interface MappingRowProps {
  readonly sentence: SentenceView;
  readonly view: Pick<SopView, 'steps' | 'allowed' | 'canDecide' | 'basis'>;
  readonly busy: boolean;
  readonly onDecide: (d: Decision) => void;
}

export const MappingRow = forwardRef<HTMLLIElement, MappingRowProps>(function MappingRow({ sentence, view, busy, onDecide }, ref) {
  const [picking, setPicking] = useState(false);
  const n = sentence.idx + 1;
  const shown = sentence.decision === 'reject' ? sentence.proposal : (sentence.mapping ?? sentence.proposal);
  const jira = shown === null ? null : jiraNameOf(shown, view);
  const countText = sentence.count !== null ? t('sop.match.count', { k: sentence.count.k, n: sentence.count.n }) : shown?.kind === 'activity' && view.basis?.countsAvailable === false ? t('sop.match.countUnavailable') : null;
  const state = sentence.decision === null ? (shown === null || shown.kind === 'none' ? null : t('sop.state.suggested')) : t(STATE_KEY[sentence.decision]);
  const canConfirm = sentence.decision === null && sentence.proposal !== null && sentence.proposal.kind !== 'none';
  /** Nothing was proposed (mapping failed, or the LLM was off) and the owner hasn't matched it yet. */
  const unproposed = sentence.decision === null && (sentence.proposal === null || sentence.proposal.kind === 'none');
  return (
    <li ref={ref} tabIndex={-1} className={`sop-row${sentence.decision === 'reject' ? ' sop-row-rejected' : ''}`}>
      <p className="sop-row-n muted">{t('sop.row.sentence', { n })}</p>
      <p className="sop-sentence">{sentence.text}</p>
      {unproposed ? (
        <p className="sop-match muted">{t('sop.match.unmatched')}</p>
      ) : (
        shown !== null && (
          <p className="sop-match">
            {mappingText(shown, view)}
            {/* Its own line, not a middle-dot meta string (design README §2); the space keeps the names apart. */}
            {jira !== null && <>{' '}<span className="muted sop-match-jira">{t('sop.match.jira', { name: jira })}</span></>}
          </p>
        )
      )}
      <p className="sop-row-meta">
        {countText !== null && <Badge family="neutral" icon="chart-bar">{countText}</Badge>}
        {state !== null && (sentence.decision === 'reject' ? <Badge family="neutral" icon="cross-circle">{state}</Badge> : sentence.decision === null ? <Badge family="information" icon="ai-generative-text-summary">{state}</Badge> : <Badge family="success" icon="check-circle">{state}</Badge>)}
      </p>
      {view.canDecide && !picking && (
        <p className="actions sop-row-actions">
          {canConfirm && <button type="button" className="button" disabled={busy} aria-label={t('sop.match.confirmAria', { n })} onClick={() => onDecide({ action: 'confirm' })}>{t('sop.match.confirm')}</button>}
          {sentence.decision !== 'reject' && !unproposed && <button type="button" className="button" disabled={busy} aria-label={t('sop.match.rejectAria', { n })} onClick={() => onDecide({ action: 'reject' })}>{t('sop.match.reject')}</button>}
          <button type="button" className="button" disabled={busy} aria-label={t('sop.match.changeAria', { n })} onClick={() => setPicking(true)}>{t('sop.match.change')}</button>
        </p>
      )}
      {picking && <MappingPicker n={n} view={view} initial={shown} busy={busy} onCancel={() => setPicking(false)} onSave={(m) => (setPicking(false), onDecide({ action: 'manual', mapping: m }))} />}
    </li>
  );
});
