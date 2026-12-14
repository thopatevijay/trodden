import { t, type MessageKey } from '../../../i18n/t';
import type { DecideAction, ItemView } from './suggestionsApi';

/**
 * One suggestion from comments (components.md §4 "Item suggested from comments", §13 per-item accept):
 * the label-source chip, the LLM label, where it would go, the quote as plain text, the source issue
 * keys and "k of n sampled". Accept and Dismiss act on this item only; there is no bulk accept. All
 * text here is untrusted and rendered as React text nodes, never as HTML (ADR-0012).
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
  readonly onDecide: (action: DecideAction) => void;
}

function Sources({ item }: { item: ItemView }) {
  const keys = item.sources.flatMap((s) => (s.issueKey === null ? [] : [s.issueKey]));
  const hidden = item.sources.length - keys.length;
  return (
    <p className="suggestion-sources muted">
      {keys.length > 0 && <span>{t('suggestions.sources', { keys: keys.join(', ') })}</span>}
      {hidden > 0 && <span>{t('suggestions.sourceHidden', { count: hidden })}</span>}
    </p>
  );
}

function Controls({ item, state, onDecide }: Pick<SuggestionItemProps, 'item' | 'state' | 'onDecide'>) {
  const busy = state.saving !== null;
  if (item.decision !== 'pending') {
    return (
      <div className="accept-group" role="group" aria-label={item.label}>
        <span className={`badge ${item.decision === 'accepted' ? 'badge-success' : 'badge-neutral'}`}>{t(item.decision === 'accepted' ? 'accept.accepted' : 'accept.dismissed')}</span>
        <button type="button" className="link-button" disabled={busy} aria-label={t('accept.undoAria', { item: item.label })} onClick={() => onDecide('undo')}>{t('accept.undo')}</button>
      </div>
    );
  }
  return (
    <div className="accept-group" role="group" aria-label={item.label}>
      <button type="button" className={`button${state.saving === 'accept' ? ' is-loading' : ''}`} disabled={busy} aria-busy={state.saving === 'accept'} aria-label={t('accept.acceptAria', { item: item.label })} onClick={() => onDecide('accept')}>
        {t('accept.accept')}
      </button>
      <button type="button" className={`button button-subtle${state.saving === 'reject' ? ' is-loading' : ''}`} disabled={busy} aria-busy={state.saving === 'reject'} aria-label={t('accept.dismissAria', { item: item.label })} onClick={() => onDecide('reject')}>
        {t('accept.dismiss')}
      </button>
    </div>
  );
}

export function SuggestionItem({ item, sampled, canDecide, state, onDecide }: SuggestionItemProps) {
  return (
    <li className="suggestion">
      <div className="suggestion-head">
        <span className="lozenge lozenge-llm" title={t('labelSource.comments.tip')}>{t('labelSource.comments')}</span>
        <span className="evidence">{t('suggestions.support', { k: item.k, n: sampled })}</span>
      </div>
      <p className="suggestion-label" dir="auto">{item.label}</p>
      <p className="muted" dir="auto">{t('suggestions.after', { step: item.afterStep })}</p>
      {item.quote !== null ? (
        <figure className="suggestion-quote">
          <figcaption className="visually-hidden">{t('suggestions.quoteLabel')}</figcaption>
          <blockquote dir="auto">{item.quote}</blockquote>
        </figure>
      ) : (
        <p className="muted">{t('suggestions.noQuote')}</p>
      )}
      <Sources item={item} />
      {canDecide && <Controls item={item} state={state} onDecide={onDecide} />}
      <div aria-live="polite">
        {state.saving !== null && <p className="muted">{t('accept.saving')}</p>}
        {state.error !== null && (
          <p className="error-text">
            {t(state.error)}{' '}
            {state.last !== null && canDecide && <button type="button" className="link-button" onClick={() => state.last !== null && onDecide(state.last)}>{t('common.retry')}</button>}
          </p>
        )}
      </div>
    </li>
  );
}
