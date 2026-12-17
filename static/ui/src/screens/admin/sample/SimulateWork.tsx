import { useEffect, useId, useRef } from 'react';
import { Notice } from '../../../components/Message';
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

/**
 * Status of the newest batch. Starting a batch disables the focused button, so focus moves to the
 * progress block (tabIndex -1) instead of falling to the page; announcements come from the page's
 * polite live region (SampleWorkspace `useAnnouncement`), so these blocks are not live regions.
 */
function Status({ simulation, focusOnRun }: { simulation: Extract<SimulationView, { available: true }>; focusOnRun: boolean }) {
  const id = useId();
  const progress = useRef<HTMLDivElement>(null);
  const outcome = useRef<HTMLDivElement>(null);
  const b = simulation.batch;
  const running = b?.state === 'running';
  const wasRunning = useRef(false);
  useEffect(() => {
    if (running && focusOnRun) progress.current?.focus();
    // The focused progress block is removed when the batch ends: focus moves to the outcome, not the body.
    if (!running && wasRunning.current && focusOnRun && document.activeElement === document.body) outcome.current?.focus();
    wasRunning.current = running;
  }, [running, focusOnRun]);
  if (b === null) return null;
  if (b.state === 'running') {
    return (
      <div className="progress" ref={progress} tabIndex={-1}>
        <progress id={id} className="sample-progress" value={b.done} max={Math.max(b.total, 1)} aria-label={t('admin.sample.simulateProgressLabel')} />
        <p className="progress-text">
          <label htmlFor={id}>{t('admin.sample.simulating', { done: b.done, total: b.total })}</label>
        </p>
      </div>
    );
  }
  if (b.state === 'done') {
    return (
      <div ref={outcome} tabIndex={-1} className="simulate-outcome">
        <Notice tone="success">
          <p>{t('admin.sample.simulated', { count: b.total })}</p>
        </Notice>
      </div>
    );
  }
  return (
    <div ref={outcome} tabIndex={-1} className="simulate-outcome">
      <Notice tone="danger" role="alert">
        <h3>{t('admin.sample.simulateFailed.title')}</h3>
        <p>{t('admin.sample.simulateFailed.body', { done: b.done, total: b.total, reason: t(REASON_KEY[b.failed ?? 'other']) })}</p>
      </Notice>
    </div>
  );
}

export function SimulateWork({ simulation, busy, onSimulate }: SimulateWorkProps) {
  const helpId = useId();
  const reasonId = useId();
  const pressed = useRef(false);
  if (!simulation.available) {
    return (
      <div className="simulate">
        <button type="button" className="button button-primary" disabled aria-describedby={`${reasonId} ${helpId}`}>
          {t('admin.sample.simulate')}
        </button>
        <p id={reasonId} className="muted">
          {t('admin.sample.simulateNeedsApproval')}
        </p>
        <p id={helpId} className="muted">
          {t('admin.sample.simulateHelp', { count: simulation.size, skips: simulation.skips })}
        </p>
      </div>
    );
  }
  const running = simulation.batch?.state === 'running';
  const failed = simulation.batch?.state === 'failed';
  const press = (): void => {
    pressed.current = true;
    onSimulate();
  };
  return (
    <div className="simulate">
      <Status simulation={simulation} focusOnRun={pressed.current} />
      <button type="button" className="button button-primary" onClick={press} disabled={busy || running} aria-describedby={helpId}>
        {t(failed ? 'admin.sample.simulateResume' : 'admin.sample.simulate')}
      </button>
      <p id={helpId} className="muted">
        {t('admin.sample.simulateHelp', { count: simulation.size, skips: simulation.skips })}
      </p>
    </div>
  );
}
