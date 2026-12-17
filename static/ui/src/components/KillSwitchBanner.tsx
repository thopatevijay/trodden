import { t } from '../i18n/t';
import { Glyph } from './Icon';

/**
 * The global kill-switch banner (`@atlaskit/banner` pattern, admin.md "Kill switch on", home.md):
 * full width at the top of every Trodden page while an admin has paused LLM use and agent responses.
 * Hidden when the switch is off or unknown.
 */
export function KillSwitchBanner({ on }: { on: boolean }) {
  if (!on) return null;
  return (
    <div className="kill-banner" role="region" aria-label={t('status.killSwitchOn')}>
      <Glyph name="power-plug" size="medium" />
      <p>{t('common.killSwitch.banner')}</p>
    </div>
  );
}
