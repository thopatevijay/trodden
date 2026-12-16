import { t } from '../../i18n/t';
import type { PanelPosition, PanelStep, PanelView } from './types';

export type StepState = 'done' | 'current' | 'upcoming' | 'skipped';

/** The step's name: owner or LLM wording, or the live status name; never guessed (ADR-0024). */
export function stepName(step: PanelStep): string {
  return step.label ?? t('issuePanel.step.unnamed', { id: step.statusId ?? step.key });
}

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

/**
 * One step row. A skipped step reads "Not done yet", with no blame; an owner-decides step still ahead
 * reads "Owner decides", as the served procedure says. The state is text, not only an icon.
 */
function Row({ step, state }: { step: PanelStep; state: StepState }) {
  return (
    <li className={`ip-step ip-step-${state}`} {...(state === 'current' ? { 'aria-current': 'step' as const } : {})}>
      <span className="ip-step-mark" aria-hidden="true" />
      <span className="ip-step-name">{stepName(step)}</span>
      {state === 'skipped' ? <span className="ip-step-note">{t(STATE_TEXT[state])}</span> : <span className="visually-hidden">{t(STATE_TEXT[state])}</span>}
      {step.ownerDecides && state === 'upcoming' && <span className="ip-step-note">{t('path.branch.ownerDecides')}</span>}
      {(step.alsoDone ?? []).length > 0 && (
        <ul className="ip-also">
          {(step.alsoDone ?? []).map((a) => <li key={a.label} className="ip-step-note" dir="auto">{t('accepted.line', { count: a.cases, label: a.label })}</li>)}
        </ul>
      )}
    </li>
  );
}

/**
 * The compact step list (done, current, upcoming). A skipped step reads "Not done yet", with no blame.
 * An untaken owner-decides split after the current step is one row holding its options as
 * alternatives, so the list has exactly "y" rows, as "step x of y" says.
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
                  <span className="ip-step-note">{t('path.branch.ownerDecides')}</span>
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
