import { useId, useLayoutEffect, useRef, type ReactNode, type RefObject } from 'react';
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

/** Space kept between the dialog and the edge of the frame, in px. */
const EDGE = 16;

/**
 * Places the dialog level with its trigger (v1.0.4). Custom UI frames such as `jira:adminPage` grow to
 * their content's height, so the frame's viewport can be far taller than the part on screen, and a
 * dialog centred in it can open out of sight (a Remove that "did nothing"). The trigger was just
 * pressed, so it is on screen: the dialog is centred on it, kept inside the frame. Written through
 * CSSOM (a custom property), which the Forge CSP allows, never as a style attribute.
 */
function placeAt(dialog: HTMLElement, anchor: HTMLElement | null): void {
  // No trigger to measure (it re-rendered away): keep the last position rather than jump to the centre.
  if (anchor === null) return;
  const at = anchor.getBoundingClientRect();
  const room = Math.max(EDGE, window.innerHeight - dialog.offsetHeight - EDGE);
  const top = Math.min(room, Math.max(EDGE, at.top + at.height / 2 - dialog.offsetHeight / 2));
  dialog.style.setProperty('--modal-top', `${Math.round(top)}px`);
  dialog.classList.add('is-anchored');
}

const keyedTrigger = (key: string | undefined): HTMLElement | null => (key === undefined ? null : document.querySelector<HTMLElement>(`[data-return-focus="${key}"]`));
const focusedElement = (): HTMLElement | null => (document.activeElement instanceof HTMLElement && document.activeElement !== document.body ? document.activeElement : null);

/**
 * Opens the dialog at its trigger and moves focus in; on close, focus returns to the trigger. The
 * trigger is looked up again on every placement (`returnTo`, the opener if still in the page, then the
 * `data-return-focus` element), and the dialog follows resizes of the frame and of itself.
 */
function useAnchoredDialog(dialog: RefObject<HTMLDivElement | null>, heading: RefObject<HTMLHeadingElement | null>, returnKey: string | undefined, back: RefObject<(() => HTMLElement | null | undefined) | undefined>): void {
  // A layout effect: the trigger is still focused and the dialog is placed before it is painted.
  useLayoutEffect(() => {
    const opener = focusedElement();
    const trigger = (): HTMLElement | null => back.current?.() ?? (opener?.isConnected === true ? opener : keyedTrigger(returnKey));
    const el = dialog.current;
    const place = (): void => {
      if (el !== null) placeAt(el, trigger());
    };
    place();
    (el?.querySelector<HTMLElement>(FIRST) ?? heading.current)?.focus({ preventScroll: true });
    el?.scrollIntoView?.({ block: 'nearest' });
    window.addEventListener('resize', place);
    const resized = typeof ResizeObserver === 'undefined' || el === null ? null : new ResizeObserver(place);
    if (el !== null) resized?.observe(el);
    return () => {
      window.removeEventListener('resize', place);
      resized?.disconnect();
      // The dialog is already out of the DOM: focus goes back to the trigger.
      trigger()?.focus();
    };
  }, [dialog, heading, returnKey, back]);
}

/**
 * The confirm dialog (components.md §12): a modal over a scrim, focus trapped inside, Esc cancels
 * unless submitting, and focus returns to the trigger. It opens level with its trigger, so it is on
 * screen inside an auto-height frame (`placeAt`). Focus starts on the first field in the body, or on
 * the title, never on the primary (no accidental confirms). The footer's DOM order is its visual
 * order: Cancel, then the action.
 */
export function ModalConfirm({ title, body, children, primary, onCancel, busy = false, returnKey, returnTo }: ModalConfirmProps) {
  const titleId = useId();
  const bodyId = useId();
  const dialog = useRef<HTMLDivElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const back = useRef(returnTo);
  back.current = returnTo;
  useAnchoredDialog(dialog, heading, returnKey, back);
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
