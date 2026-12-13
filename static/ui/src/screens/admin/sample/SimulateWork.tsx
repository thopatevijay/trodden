import { useId } from 'react';
import { t, type MessageKey } from '../../../i18n/t';
import type { FailureReason, SimulationView } from '../../../pages/admin/sampleApi';

/**
 * "Simulate new work" (admin.md, ADR-0021, M3-05): resolves a batch of new sample refunds after v1
 * is approved, six of them skipping the legal check, and queues each for its conformance check.
 * Disabled with a visible reason before v1; progress while a batch runs; done and failed states.
 * Counts only: sample timestamps are seed-time, so no durations are shown.
 */

const REASON_KEY: Readonly<Record<FailureReason, MessageKey>> = {
  rate_limited: 'admin.sample.failed.reasonJira',
  forbidden: 'admin.sample.failed.reasonPermission',
  stalled: 'admin.sample.simulateFailed.stalled',
  foreign_items: 'admin.sample.failed.reasonOther',
  other: 'admin.sample.failed.reasonOther',
};

export interface SimulateWorkProps {
  readonly simulation: SimulationView;
  /** Another sample action is in flight. */
  readonly busy: boolean;
  readonly onSimulate: () => void;
}

function Status({ simulation }: { simulation: Extract<SimulationView, { available: true }> }) {
  const id = useId();
  const b = simulation.batch;
  if (b === null) return null;
  if (b.state === 'running') {
    return (
      <div className="progress">
        <progress id={id} className="sample-progress" value={b.done} max={Math.max(b.total, 1)} aria-label={t('admin.sample.simulateProgressLabel')} />
        <p className="progress-text">
          <label htmlFor={id}>{t('admin.sample.simulating', { done: b.done, total: b.total })}</label>
        </p>
      </div>
    );
  }
  if (b.state === 'done') {
    return (
      <div className="message message-success" role="status">
        <p>{t('admin.sample.simulated', { count: b.total })}</p>
      </div>
    );
  }
  return (
    <div className="message message-danger" role="alert">
      <h3>{t('admin.sample.simulateFailed.title')}</h3>
      <p>{t('admin.sample.simulateFailed.body', { done: b.done, total: b.total, reason: t(REASON_KEY[b.failed ?? 'other']) })}</p>
    </div>
  );
}

export function SimulateWork({ simulation, busy, onSimulate }: SimulateWorkProps) {
  const helpId = useId();
  if (!simulation.available) {
    return (
      <div className="simulate">
        <button type="button" className="button button-primary" disabled aria-describedby={helpId}>
          {t('admin.sample.simulate')}
        </button>
        <p id={helpId} className="muted">
          {t('admin.sample.simulateNeedsApproval')}
        </p>
      </div>
    );
  }
  const running = simulation.batch?.state === 'running';
  const failed = simulation.batch?.state === 'failed';
  return (
    <div className="simulate">
      <Status simulation={simulation} />
      <button type="button" className="button button-primary" onClick={onSimulate} disabled={busy || running} aria-describedby={helpId}>
        {t(failed ? 'admin.sample.simulateResume' : 'admin.sample.simulate')}
      </button>
      <p id={helpId} className="muted">
        {t('admin.sample.simulateHelp', { count: simulation.size, skips: simulation.skips })}
      </p>
    </div>
  );
}
