import { useCallback, useEffect, useState } from 'react';
import { isNotFound } from '../../../api';
import { t, type MessageKey } from '../../../i18n/t';
import { SuggestionItem, type ItemState } from './SuggestionItem';
import { SuggestionsToggle } from './SuggestionsToggle';
import { isView, type DecideAction, type SuggestionsApi, type SuggestionsView } from './suggestionsApi';

/**
 * "Suggested from comments" in the draft review (M3-08; components.md §4 and §13). States: loading,
 * error, off, reading comments (polled), unavailable (LLM fallback), empty, items. Each item is
 * accepted or dismissed on its own: there is no bulk accept on this screen.
 */
export interface SuggestionsSectionProps {
  readonly api: SuggestionsApi;
  readonly runId: string;
  /** False on an approved or read-only draft: no decisions and no setting change from here. */
  readonly editable: boolean;
  /** Poll interval while comments are being read. */
  readonly pollMs?: number;
}

type Load = { kind: 'loading' } | { kind: 'error' } | { kind: 'ready'; view: SuggestionsView };

const IDLE: ItemState = { saving: null, error: null, last: null };
const MAX_POLLS = 40;

const UNAVAILABLE: Readonly<Record<string, MessageKey>> = { kill_switch: 'draft.llm.reason.paused', cap_reached: 'draft.llm.reason.cap' };
const DECIDE_ERROR: Readonly<Record<string, MessageKey>> = { source_not_found: 'suggestions.sourceNotFound' };

function useSuggestions(api: SuggestionsApi, runId: string, pollMs: number) {
  const [load, setLoad] = useState<Load>({ kind: 'loading' });
  const [polls, setPolls] = useState(0);
  const reload = useCallback(() => {
    api.list(runId).then((r) => setLoad(isView(r) ? { kind: 'ready', view: r } : { kind: 'error' }), () => setLoad({ kind: 'error' }));
  }, [api, runId]);
  useEffect(reload, [reload]);
  const pending = load.kind === 'ready' && load.view.state === 'pending';
  useEffect(() => {
    if (!pending || polls >= MAX_POLLS) return undefined;
    const timer = setTimeout(() => (setPolls((n) => n + 1), reload()), pollMs);
    return () => clearTimeout(timer);
  }, [pending, polls, pollMs, reload]);
  return { load, setLoad, reload };
}

function Body({ view, editable, states, decide }: { view: SuggestionsView; editable: boolean; states: Readonly<Record<number, ItemState>>; decide: (idx: number, a: DecideAction) => void }) {
  if (view.state === 'off') return <p className="muted">{t('exceptions.commentsOff')}</p>;
  if (view.state === 'pending') return <p className="muted" role="status">{t('suggestions.pending')}</p>;
  if (view.state === 'unavailable') return <p className="message message-information">{t(UNAVAILABLE[view.reason ?? ''] ?? 'suggestions.unavailable')}</p>;
  if (view.items.length === 0) return <p className="muted">{t('suggestions.empty')}</p>;
  const pendingCount = view.items.filter((i) => i.decision === 'pending').length;
  return (
    <>
      <p className="muted">{t('suggestions.intro')}</p>
      {pendingCount > 0 && <p className="muted">{t('accept.pendingCount', { count: pendingCount })}</p>}
      <ul className="suggestions">
        {view.items.map((item) => (
          <SuggestionItem key={item.idx} item={item} sampled={view.sampled} canDecide={editable && view.canDecide} state={states[item.idx] ?? IDLE} onDecide={(a) => decide(item.idx, a)} />
        ))}
      </ul>
    </>
  );
}

export function SuggestionsSection({ api, runId, editable, pollMs = 4_000 }: SuggestionsSectionProps) {
  const { load, setLoad, reload } = useSuggestions(api, runId, pollMs);
  const [states, setStates] = useState<Record<number, ItemState>>({});
  const [setting, setSetting] = useState({ saving: false, saveError: false });
  const put = (idx: number, s: ItemState) => setStates((m) => ({ ...m, [idx]: s }));

  const decide = (idx: number, action: DecideAction): void => {
    put(idx, { saving: action, error: null, last: null });
    const failed = (key: MessageKey) => put(idx, { saving: null, error: key, last: action });
    api.decide(runId, idx, action).then(
      (r) => {
        if (isView(r)) return (put(idx, IDLE), setLoad({ kind: 'ready', view: r }));
        failed(!isNotFound(r) ? (DECIDE_ERROR[r.reason] ?? 'accept.saveFailed') : 'accept.saveFailed');
      },
      () => failed('accept.saveFailed'),
    );
  };

  const toggle = (on: boolean): void => {
    setSetting({ saving: true, saveError: false });
    api.setting(runId, on).then(
      (r) => (setSetting({ saving: false, saveError: !('on' in r) }), 'on' in r && reload()),
      () => setSetting({ saving: false, saveError: true }),
    );
  };

  let body;
  if (load.kind === 'loading') body = <div aria-busy="true"><span className="visually-hidden">{t('suggestions.loading')}</span><div className="skeleton" /><div className="skeleton" /></div>;
  else if (load.kind === 'error') {
    body = (
      <div className="message message-danger">
        <p>{t('suggestions.error')}</p>
        <p><button type="button" className="button" onClick={reload}>{t('common.retry')}</button></p>
      </div>
    );
  } else body = <Body view={load.view} editable={editable} states={states} decide={decide} />;
  return (
    <section aria-labelledby="suggestions-title" className="suggestions-section">
      <h2 id="suggestions-title" className="section-title">{t('suggestions.title')}</h2>
      {load.kind === 'ready' && <SuggestionsToggle on={load.view.on} canChange={editable && load.view.canDecide} saving={setting.saving} saveError={setting.saveError} onChange={toggle} />}
      {body}
    </section>
  );
}
