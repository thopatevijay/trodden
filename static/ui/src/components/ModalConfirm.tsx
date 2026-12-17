import { useEffect, useId, useRef, type ReactNode } from 'react';
import { t } from '../i18n/t';
import { trapKeys } from './focus';

const FIRST = 'input:not([disabled]), textarea:not([disabled]), select:not([disabled])';

export interface ModalConfirmProps {
  readonly title: string;
  readonly body: string;
  /** Extra body content (a note field, an error block), between the body text and the footer. */
  readonly children?: ReactNode;
  readonly primary: { readonly label: string; readonly onClick: () => void; readonly danger?: boolean };
  readonly onCancel: () => void;
  /** Submitting: the primary shows a spinner, Cancel is disabled and Esc does nothing (components.md §12). */
  readonly busy?: boolean;
  /** A `data-return-focus` key, for a trigger that re-renders while the dialog is open. */
  readonly returnKey?: string;
  /** The trigger to return focus to, when it isn't the element focused as the dialog opened. */
  readonly returnTo?: () => HTMLElement | null | undefined;
}

/**
 * The confirm dialog (components.md §12): a modal over a scrim, focus trapped inside, Esc cancels
 * unless submitting, and focus returns to the trigger. Focus starts on the first field in the body,
 * or on the title, never on the primary (no accidental confirms). The footer's DOM order is its
 * visual order: Cancel, then the action.
 */
export function ModalConfirm({ title, body, children, primary, onCancel, busy = false, returnKey, returnTo }: ModalConfirmProps) {
  const titleId = useId();
  const bodyId = useId();
  const dialog = useRef<HTMLDivElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const back = useRef(returnTo);
  back.current = returnTo;
  useEffect(() => {
    const opener = document.activeElement instanceof HTMLElement && document.activeElement !== document.body ? document.activeElement : null;
    (dialog.current?.querySelector<HTMLElement>(FIRST) ?? heading.current)?.focus();
    // On close (the dialog is already out of the DOM), focus goes back to the trigger.
    return () => {
      const keyed = returnKey === undefined ? null : document.querySelector<HTMLElement>(`[data-return-focus="${returnKey}"]`);
      const target = back.current?.() ?? (opener !== null && document.body.contains(opener) ? opener : keyed);
      target?.focus();
    };
  }, [returnKey]);
  return (
    <div className="modal-scrim">
      <div ref={dialog} className="modal" role="alertdialog" aria-modal="true" aria-labelledby={titleId} aria-describedby={bodyId} onKeyDown={(e) => trapKeys(e, busy ? null : onCancel)}>
        <h2 id={titleId} ref={heading} tabIndex={-1} className="modal-title">{title}</h2>
        <div className="modal-body">
          <p id={bodyId}>{body}</p>
          {children}
        </div>
        <p className="modal-footer">
          <button type="button" className="button" disabled={busy} onClick={onCancel}>{t('common.cancel')}</button>
          <button type="button" className={`button ${primary.danger === true ? 'button-danger' : 'button-primary'}${busy ? ' is-loading' : ''}`} aria-disabled={busy} aria-busy={busy} onClick={() => !busy && primary.onClick()}>
            {busy && <span className="spinner" aria-hidden="true" />}
            {primary.label}
          </button>
        </p>
      </div>
    </div>
  );
}
