import { Skeleton } from '../../../components/Skeleton';
import SectionMessage, { SectionMessageAction } from '@atlaskit/section-message';
import { useCallback, useEffect, useState } from 'react';
import { isNotFound } from '../../../api';
import { useSlow } from '../../../components/useSlow';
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
  /** Step key → its label on this page, so "After …" names a step the reader can see. */
  readonly stepLabels?: ReadonlyMap<string, string>;
  readonly openIssue?: (key: string) => void;
  /** Reports the setting and the pending count (for the approve bar and the honesty line). */
  readonly onSummary?: (s: SuggestionsSummary) => void;
}

export interface SuggestionsSummary {
  readonly on: boolean;
  readonly pending: number;
}

type Load = { kind: 'loading' } | { kind: 'error' } | { kind: 'ready'; view: SuggestionsView };

const IDLE: ItemState = { saving: null, error: null, last: null };
const MAX_POLLS = 40;

const UNAVAILABLE: Readonly<Record<string, MessageKey>> = { kill_switch: 'suggestions.paused', cap_reached: 'draft.llm.reason.cap' };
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

interface BodyProps {
  readonly view: SuggestionsView;
  readonly canDecide: boolean;
  readonly states: Readonly<Record<number, ItemState>>;
  readonly stepLabels: ReadonlyMap<string, string>;
  readonly openIssue: ((key: string) => void) | undefined;
  readonly decide: (idx: number, a: DecideAction) => void;
}

/** A notice in the section (components.md §11): `@atlaskit/section-message`, headed under the section's h2. */
function Notice({ tone, title, body, retry }: { tone: 'information' | 'error'; title: string; body?: string; retry?: () => void }) {
  const actions = retry === undefined ? undefined : [<SectionMessageAction key="retry" onClick={retry}>{t('common.retry')}</SectionMessageAction>];
  return (
    <div className="suggestions-notice">
      <SectionMessage appearance={tone} title={title} headingLevel="h3" {...(actions === undefined ? {} : { actions })}>
        {body !== undefined && <p>{body}</p>}
      </SectionMessage>
    </div>
  );
}

function Body({ view, canDecide, states, stepLabels, openIssue, decide }: BodyProps) {
  if (view.state === 'off') return <p className="muted">{t('exceptions.commentsOff')}</p>;
  if (view.state === 'pending') return <p className="muted" role="status">{t('suggestions.pending')}</p>;
  if (view.state === 'unavailable') return <Notice tone="information" title={t('suggestions.unavailableTitle')} body={t(UNAVAILABLE[view.reason ?? ''] ?? 'suggestions.unavailable')} />;
  if (view.items.length === 0) return <p className="muted">{t('suggestions.empty')}</p>;
  const pendingCount = view.items.filter((i) => i.decision === 'pending').length;
  return (
    <>
      {!canDecide && !view.on && <p className="muted">{t('suggestions.introReadOnly')}</p>}
      {canDecide && pendingCount > 0 && <p className="muted">{t('accept.pendingCount', { count: pendingCount })}</p>}
      <ul className="suggestions">
        {view.items.map((item) => (
          <SuggestionItem key={item.idx} item={item} sampled={view.sampled} canDecide={canDecide} state={states[item.idx] ?? IDLE} afterStep={stepLabels.get(item.afterStepKey) ?? item.afterStep} {...(openIssue === undefined ? {} : { openIssue })} onDecide={(a) => decide(item.idx, a)} />
        ))}
      </ul>
    </>
  );
}

const NO_LABELS: ReadonlyMap<string, string> = new Map();

export function SuggestionsSection({ api, runId, editable, pollMs = 4_000, stepLabels = NO_LABELS, openIssue, onSummary }: SuggestionsSectionProps) {
  const { load, setLoad, reload } = useSuggestions(api, runId, pollMs);
  const slow = useSlow(load.kind === 'loading');
  const [states, setStates] = useState<Record<number, ItemState>>({});
  const [setting, setSetting] = useState({ saving: false, saveError: false });
  const put = (idx: number, s: ItemState) => setStates((m) => ({ ...m, [idx]: s }));
  const ready = load.kind === 'ready' ? load.view : null;
  const canDecide = editable && ready?.canDecide === true;
  const summaryOn = ready?.on === true;
  const summaryPending = canDecide && ready?.state === 'ready' ? ready.items.filter((i) => i.decision === 'pending').length : 0;
  useEffect(() => {
    onSummary?.({ on: summaryOn, pending: summaryPending });
  }, [onSummary, summaryOn, summaryPending]);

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
  if (load.kind === 'loading') body = <div aria-busy="true"><p className="muted">{t('suggestions.loading')}</p><Skeleton shape="block" lines={[100, 100]} />{slow && <p className="muted" role="status">{t('common.loading.slow')}</p>}</div>;
  else if (load.kind === 'error') body = <Notice tone="error" title={t('suggestions.error')} body={t('suggestions.errorBody')} retry={reload} />;
  else body = <Body view={load.view} canDecide={canDecide} states={states} stepLabels={stepLabels} openIssue={openIssue} decide={decide} />;
  return (
    <section aria-labelledby="suggestions-title" className="suggestions-section">
      <h2 id="suggestions-title" className="section-title">{t('suggestions.title')}</h2>
      {ready !== null && <SuggestionsToggle on={ready.on} canChange={canDecide} saving={setting.saving} saveError={setting.saveError} onChange={toggle} />}
      {body}
    </section>
  );
}
