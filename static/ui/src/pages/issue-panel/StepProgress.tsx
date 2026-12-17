import { t } from '../../i18n/t';
import { AheadArms, OwnerDecidesMark } from './OwnerDecides';
import { stepName } from './stepName';
import type { Because, PanelPosition, PanelStep, PanelView } from './types';

export { stepName };

export type StepState = 'done' | 'current' | 'upcoming' | 'skipped';

export function stateOf(key: string, position: PanelPosition): StepState {
  if (position.current === key) return 'current';
  if (position.completed.includes(key)) return 'done';
  if (position.skipped.includes(key)) return 'skipped';
  return 'upcoming';
}

const STATE_TEXT = {
  done: 'issuePanel.step.done',
  current: 'issuePanel.step.current',
  upcoming: 'issuePanel.step.upcoming',
  skipped: 'issuePanel.step.skipped',
} as const;

/** "Doesn't apply (Amount is 50)": the item's own value for a condition of a rule that doesn't hold. */
const notAppliesText = (b: Because): string => (b.value === '' ? t('issuePanel.step.notAppliesEmpty', { field: b.field }) : t('issuePanel.step.notApplies', { field: b.field, value: b.value }));

/** Accepted activities under a step; on a step still ahead the panel says "Usually also done". */
function AlsoDone({ step, ahead }: { step: PanelStep; ahead: boolean }) {
  if ((step.alsoDone ?? []).length === 0) return null;
  const key = ahead ? 'issuePanel.accepted.usually' : 'accepted.line';
  return (
    <ul className="ip-also">
      {(step.alsoDone ?? []).map((a) => <li key={a.label} className="ip-step-note" dir="auto">{t(key, { count: a.cases, label: a.label })}</li>)}
    </ul>
  );
}

/**
 * One step row. A skipped step reads "Not done yet", with no blame; a rule step that doesn't apply is
 * muted and says why; an owner-decides step still ahead carries the marker and names both arms with
 * their counts. The state is text, not only an icon.
 */
function Row({ step, state }: { step: PanelStep; state: StepState }) {
  const na = step.notApplicable !== undefined;
  const decides = step.ownerDecides && state === 'upcoming';
  return (
    <li className={`ip-step ip-step-${na ? 'na' : state}`} {...(state === 'current' ? { 'aria-current': 'step' as const } : {})}>
      <span className="ip-step-mark" aria-hidden="true" />
      <span className="ip-step-name">{stepName(step)}</span>
      {na ? (step.notApplicable ?? []).map((b) => <span key={b.field} className="ip-step-note">{notAppliesText(b)}</span>) : state === 'skipped' ? <span className="ip-step-note">{t(STATE_TEXT[state])}</span> : state === 'current' ? <span className="lozenge ip-current-tag">{t(STATE_TEXT[state])}</span> : <span className="visually-hidden">{t(STATE_TEXT[state])}</span>}
      {decides && <OwnerDecidesMark />}
      <AlsoDone step={step} ahead={state === 'upcoming' && !na} />
      {decides && step.ahead !== undefined && <AheadArms split={step.ahead} />}
    </li>
  );
}

/**
 * The compact step list (done, current, upcoming). A skipped step reads "Not done yet", with no blame.
 * An untaken owner-decides split after the current step is one row holding its options as
 * alternatives, so the list can have fewer rows than "y" (the served count, #118).
 */
export function StepProgress({ steps, position, version, split = null }: { steps: readonly PanelStep[]; position: PanelPosition; version: number; split?: PanelView['split'] }) {
  const inSplit = new Set((split?.options ?? []).map((o) => o.step.key));
  return (
    <section className="ip-steps" aria-labelledby="ip-steps-title">
      <h3 id="ip-steps-title" className="ip-h3">{t('issuePanel.steps', { version })}</h3>
      <ol className="ip-step-list">
        {steps.map((step) => {
          if (split !== null && inSplit.has(step.key)) {
            return (
              <li key={`split-${step.key}`} className="ip-step ip-step-upcoming ip-step-decides">
                <span className="ip-step-mark" aria-hidden="true" />
                <div className="ip-split">
                  <OwnerDecidesMark />
                  <ul className="ip-split-options">
                    {split.options.map((o) => <li key={o.step.key} className="ip-step-name">{stepName(o.step)}</li>)}
                  </ul>
                </div>
              </li>
            );
          }
          return <Row key={step.key} step={step} state={stateOf(step.key, position)} />;
        })}
      </ol>
    </section>
  );
}
