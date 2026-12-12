import { t } from '../i18n/t';
import type { RunState } from '../api';

const STAGE: Record<Exclude<RunState, 'drafted' | 'failed'>, { step: number; text: () => string }> = {
  queued: { step: 1, text: () => t('run.stage.queued') },
  collecting: { step: 2, text: () => t('run.stage.collectingStart') },
  mining: { step: 3, text: () => t('run.stage.mining') },
  labelling: { step: 3, text: () => t('run.stage.labelling') },
};

/** One-line run progress: the current stage as text, with a decorative bar. */
export function RunProgress({ state }: { state: Exclude<RunState, 'drafted' | 'failed'> }) {
  const stage = STAGE[state];
  return (
    <div className="progress" role="status" aria-label={t('run.trackerAria')}>
      <div className="progress-bar" aria-hidden="true">
        <div className={`progress-fill progress-fill-${stage.step}`} />
      </div>
      <p className="progress-text">{stage.text()}</p>
    </div>
  );
}
