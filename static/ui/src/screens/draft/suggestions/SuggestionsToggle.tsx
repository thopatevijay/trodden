import Toggle from '@atlaskit/toggle';
import { useId } from 'react';
import { t } from '../../../i18n/t';

/**
 * "Suggest from comments" for this procedure (M3-08, ADR-0020): off by default. The owner or a project
 * admin can change it; everyone else sees it read-only. The server re-checks who may change it, so
 * `canChange` only shapes the UI. Turning it on reads comments on up to 50 of the run's cases.
 */
export interface SuggestionsToggleProps {
  readonly on: boolean;
  readonly canChange: boolean;
  readonly saving: boolean;
  readonly saveError: boolean;
  readonly onChange: (on: boolean) => void;
}

export function SuggestionsToggle({ on, canChange, saving, saveError, onChange }: SuggestionsToggleProps) {
  const id = useId();
  const helpId = `${id}-help`;
  return (
    <div className="suggestions-setting">
      <div className="suggestions-setting-row">
        <label className="suggestions-setting-label" htmlFor={id}>{t('suggestions.setting.label')}</label>
        <Toggle id={id} size="large" isChecked={on} isDisabled={!canChange || saving} onChange={() => onChange(!on)} descriptionId={helpId} />
      </div>
      <div id={helpId}>
        {!canChange && <p>{t(on ? 'suggestions.setting.stateOn' : 'suggestions.setting.stateOff')}</p>}
        <p className="muted">{t(on ? (canChange ? 'suggestions.setting.helpOn' : 'suggestions.setting.helpOnReadOnly') : 'suggestions.setting.help')}</p>
        {!canChange && <p className="muted">{t('suggestions.setting.readOnly')}</p>}
      </div>
      <div aria-live="polite">
        {saving && <p className="muted">{t('suggestions.setting.saving')}</p>}
        {saveError && <p className="error-text">{t('suggestions.setting.saveError')}</p>}
      </div>
    </div>
  );
}
