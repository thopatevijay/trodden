import { useId, useState } from 'react';
import { Badge, Glyph } from '../../../components/Icon';
import { t, type MessageKey } from '../../../i18n/t';
import type { DecideAction, ItemView } from './suggestionsApi';

/**
 * One suggestion from comments (components.md §4 "Item suggested from comments", §13 per-item accept):
 * the label-source chip, the LLM label, the step it would follow (as labelled on this page), the quote
 * as plain text, and "k of n sampled", which opens the distinct cases it came from. Accept and Dismiss
 * act on this item only; there is no bulk accept. All text here is untrusted and rendered as React text
 * nodes, never as HTML (ADR-0012).
 */
export interface ItemState {
  readonly saving: DecideAction | null;
  readonly error: MessageKey | null;
  /** The action that failed, for Retry. */
  readonly last: DecideAction | null;
}

export interface SuggestionItemProps {
  readonly item: ItemView;
  readonly sampled: number;
  readonly canDecide: boolean;
  readonly state: ItemState;
  /** The step's label as shown in the draft; falls back to the server's Jira name. */
  readonly afterStep: string;
  readonly openIssue?: (key: string) => void;
  readonly onDecide: (action: DecideAction) => void;
}

/** The distinct cases behind "k of n sampled": keys open the issue; ones the viewer can't see are counted. */
function CaseList({ item, id, open, openIssue }: Pick<SuggestionItemProps, 'item' | 'openIssue'> & { id: string; open: boolean }) {
  const keys = item.sources.flatMap((s) => (s.issueKey === null ? [] : [s.issueKey]));
  const hidden = item.sources.length - keys.length;
  return (
    <div id={id} className="suggestion-cases" hidden={!open}>
      <p className="muted">{t('suggestions.casesTitle')}</p>
      <ul className="suggestion-case-list">
        {keys.map((key) => (
          <li key={key}>{openIssue === undefined ? <span>{key}</span> : <button type="button" className="link-button" onClick={() => openIssue(key)}>{key}</button>}</li>
        ))}
      </ul>
      {hidden > 0 && <p className="muted">{t('suggestions.sourceHidden', { count: hidden })}</p>}
    </div>
  );
}

/**
 * The pressed button shows it is saving (components.md §13 `isLoading`) and keeps focus: it is
 * `aria-disabled`, not `disabled`, and ignores clicks. Only the other button is disabled.
 */
function DecideButton({ action, state, className, label, text, onDecide }: { action: DecideAction; state: ItemState; className: string; label: string; text: string; onDecide: (a: DecideAction) => void }) {
  const pressed = state.saving === action;
  return (
    <button type="button" className={`${className}${pressed ? ' is-loading' : ''}`} disabled={state.saving !== null && !pressed} aria-disabled={pressed || undefined} aria-busy={pressed || undefined} aria-label={label} onClick={() => state.saving === null && onDecide(action)}>
      {pressed && <span className="spinner" aria-hidden="true" />}
      {text}
    </button>
  );
}

function Controls({ item, state, onDecide }: Pick<SuggestionItemProps, 'item' | 'state' | 'onDecide'>) {
  if (item.decision !== 'pending') {
    return (
      <div className="accept-group" role="group" aria-label={item.label}>
        {item.decision === 'accepted' ? <Badge family="success" icon="check-circle" className="accept-status">{t('accept.accepted')}</Badge> : <Badge family="neutral" icon="cross-circle" className="accept-status">{t('accept.dismissed')}</Badge>}
        <DecideButton action="undo" state={state} className="link-button" label={t('accept.undoAria', { item: item.label })} text={t('accept.undo')} onDecide={onDecide} />
      </div>
    );
  }
  return (
    <div className="accept-group" role="group" aria-label={item.label}>
      <DecideButton action="accept" state={state} className="button" label={t('accept.acceptAria', { item: item.label })} text={t('accept.accept')} onDecide={onDecide} />
      <DecideButton action="reject" state={state} className="button button-subtle" label={t('accept.dismissAria', { item: item.label })} text={t('accept.dismiss')} onDecide={onDecide} />
    </div>
  );
}

function Status({ state, canDecide, onDecide }: Pick<SuggestionItemProps, 'state' | 'canDecide' | 'onDecide'>) {
  return (
    <div aria-live="polite">
      {state.saving !== null && <p className="visually-hidden">{t('accept.saving')}</p>}
      {state.error !== null && (
        <div className="suggestion-error">
          <p className="error-text"><Glyph name="status-error" />{t(state.error)}</p>
          {state.last !== null && canDecide && <button type="button" className="button" onClick={() => state.last !== null && onDecide(state.last)}>{t('common.retry')}</button>}
        </div>
      )}
    </div>
  );
}

export function SuggestionItem({ item, sampled, canDecide, state, afterStep, openIssue, onDecide }: SuggestionItemProps) {
  const [open, setOpen] = useState(false);
  const listId = useId();
  return (
    <li className="suggestion">
      <div className="suggestion-head">
        <span className="lozenge lozenge-llm" title={t('labelSource.comments.tip')}><Glyph name="ai-generative-text-summary" />{t('labelSource.comments')}</span>
        <button type="button" className="evidence-badge" aria-expanded={open} aria-controls={listId} onClick={() => setOpen(!open)}>
          {t('suggestions.support', { k: item.k, n: sampled })}
        </button>
      </div>
      <p className="suggestion-label" dir="auto">{item.label}</p>
      <p className="muted" dir="auto">{t('suggestions.after', { step: afterStep })}</p>
      {item.quote !== null ? (
        <figure className="suggestion-quote">
          <figcaption className="visually-hidden">{t('suggestions.quoteLabel')}</figcaption>
          <blockquote dir="auto">{item.quote}</blockquote>
        </figure>
      ) : (
        <p className="muted">{t('suggestions.noQuote')}</p>
      )}
      <p className="suggestion-tip muted">{t('labelSource.comments.tip')}</p>
      <CaseList item={item} id={listId} open={open} {...(openIssue === undefined ? {} : { openIssue })} />
      {canDecide && <Controls item={item} state={state} onDecide={onDecide} />}
      <Status state={state} canDecide={canDecide} onDecide={onDecide} />
    </li>
  );
}
