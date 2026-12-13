import { t } from '../../i18n/t';
import type { PanelPosition, PanelStep } from './types';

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
 * The compact step list (done, current, upcoming). A skipped step reads "Not done yet", with no
 * blame. The state is text (visible for skipped, for screen readers otherwise), not only an icon.
 */
export function StepProgress({ steps, position, version, decides = [] }: { steps: readonly PanelStep[]; position: PanelPosition; version: number; decides?: readonly PanelStep[] }) {
  // An untaken owner-decides step is listed right after the current step, marked, and not counted in "of y".
  const at = steps.findIndex((s) => s.key === position.current);
  const rows = at < 0 ? steps : [...steps.slice(0, at + 1), ...decides, ...steps.slice(at + 1)];
  return (
    <section className="ip-steps" aria-labelledby="ip-steps-title">
      <h3 id="ip-steps-title" className="ip-h3">{t('issuePanel.steps', { version })}</h3>
      <ol className="ip-step-list">
        {rows.map((step) => {
          const state = stateOf(step.key, position);
          if (decides.includes(step)) {
            return (
              <li key={step.key} className="ip-step ip-step-upcoming ip-step-decides">
                <span className="ip-step-mark" aria-hidden="true" />
                <span className="ip-step-name">{stepName(step)}</span>
                <span className="ip-step-note">{t('path.branch.ownerDecides')}</span>
              </li>
            );
          }
          return (
            <li key={step.key} className={`ip-step ip-step-${state}`} {...(state === 'current' ? { 'aria-current': 'step' as const } : {})}>
              <span className="ip-step-mark" aria-hidden="true" />
              <span className="ip-step-name">{stepName(step)}</span>
              {state === 'skipped' ? <span className="ip-step-note">{t(STATE_TEXT[state])}</span> : <span className="visually-hidden">{t(STATE_TEXT[state])}</span>}
            </li>
          );
        })}
      </ol>
    </section>
  );
}
