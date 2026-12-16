import { t } from '../../i18n/t';
import type { PanelStep } from './types';

/** The step's name: owner or LLM wording, or the live status name; never guessed (ADR-0024). */
export function stepName(step: PanelStep): string {
  return step.label ?? t('issuePanel.step.unnamed', { id: step.statusId ?? step.key });
}
