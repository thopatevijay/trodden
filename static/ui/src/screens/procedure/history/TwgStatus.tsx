import { useId, useRef, useState } from 'react';
import { t, type MessageKey } from '../../../i18n/t';
import type { RetryTwg, TwgReason, TwgView } from '../../../pages/draft-review/procedureTypes';

export type { RetryTwg };

/**
 * Teamwork Graph status on version history (docs/design/screens/history.md, M3-06, ADR-0025 amended):
 * a status chip (icon shape + visible label + colour family, tokens.md §4), the reason when the
 * version is not published, the "Not connected: how to connect" help, and Retry publishing for the
 * owner or a project admin. Only the current version carries a status: it is the one published.
 */

/** The user cap behind `too_many_users` (src/domain/delivery/principals.ts `USER_CAP`). */
export const USER_CAP = 500;

const REASON: Readonly<Record<TwgReason, MessageKey>> = {
  anyone: 'history.twg.reason.anyone',
  issue_security: 'history.twg.reason.issueSecurity',
  role_on_issue: 'history.twg.reason.roleOnIssue',
  unknown_holder: 'history.twg.reason.permissions',
  too_many_users: 'history.twg.reason.tooManyUsers',
};

export function reasonText(reason: TwgReason): string {
  return t(REASON[reason], { count: USER_CAP });
}

/** Status pattern: family class, icon shape and label. */
function chip(twg: TwgView): { family: string; icon: string; label: string } {
  switch (twg.status) {
    case 'done':
      return { family: 'badge-success', icon: 'badge-icon', label: t('history.twg.published') };
    case 'pending':
      return { family: 'badge-information', icon: 'badge-icon badge-icon-ring', label: t('history.twg.pending') };
    case 'not_connected':
      return { family: 'badge-neutral', icon: 'badge-icon badge-icon-broken', label: t('status.notConnected') };
    case 'failed':
      return { family: 'badge-danger', icon: 'badge-icon badge-icon-square', label: t('history.twg.failed') };
    case 'retired':
      return { family: 'badge-neutral', icon: 'badge-icon badge-icon-square', label: t('history.twg.retired') };
    case 'unpublishable':
      return { family: 'badge-neutral', icon: 'badge-icon badge-icon-square', label: t('history.twg.notPublished', { reason: reasonText(twg.reason) }) };
  }
}

/** The chip alone (the versions list); `short` drops the reason, which the detail column shows. */
export function TwgChip({ twg, short = false }: { twg: TwgView; short?: boolean }) {
  const c = chip(twg);
  const label = short && (twg.status === 'unpublishable' || twg.status === 'retired') ? t('history.twg.notPublishedShort') : c.label;
  return (
    <span className={`badge ${c.family} twg-chip`}>
      <span className={c.icon} aria-hidden="true" />
      {label}
    </span>
  );
}

const RETRYABLE = new Set<TwgView['status']>(['not_connected', 'failed', 'unpublishable']);

export interface TwgStatusProps {
  readonly twg: TwgView;
  readonly canRetry: boolean;
  /** Calls `twg.retry`; resolves to the new status (the parent shows it), or null on failure. Absent → no Retry button. */
  readonly onRetry?: RetryTwg;
}

/** The detail column's line: label, chip, help when not connected, and Retry. */
export function TwgStatus({ twg, canRetry, onRetry }: TwgStatusProps) {
  const id = useId();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const line = useRef<HTMLParagraphElement>(null);
  const retry = (): void => {
    if (onRetry === undefined) return;
    setBusy(true);
    setError(false);
    onRetry().then(
      (next) => {
        setBusy(false);
        if (next === null) setError(true);
        else line.current?.focus();
      },
      () => {
        setBusy(false);
        setError(true);
      },
    );
  };
  const showRetry = canRetry && onRetry !== undefined && RETRYABLE.has(twg.status);
  return (
    <section className="twg-status" aria-labelledby={`${id}-label`}>
      <p className="twg-status-line" aria-live="polite" tabIndex={-1} ref={line}>
        <span id={`${id}-label`}>{t('history.twg.label')}</span> <TwgChip twg={twg} short />
      </p>
      {twg.status === 'unpublishable' && <p className="twg-reason">{t('history.twg.notPublished', { reason: reasonText(twg.reason) })}</p>}
      {twg.status === 'retired' && <p className="twg-reason">{t('history.twg.retired')}</p>}
      {twg.status === 'not_connected' && (
        <details className="twg-howto">
          <summary>{t('history.twg.howTo')}</summary>
          <ol>
            <li>{t('history.twg.howTo.step1')}</li>
            <li>{t('history.twg.howTo.step2')}</li>
            <li>{t('history.twg.howTo.step3')}</li>
          </ol>
        </details>
      )}
      {showRetry && (
        <p className="actions">
          <button type="button" className="button" onClick={retry} disabled={busy} aria-busy={busy}>
            {t('history.twg.retry')}
          </button>
        </p>
      )}
      {error && <p className="message message-danger" role="alert">{t('history.twg.retryError')}</p>}
    </section>
  );
}
