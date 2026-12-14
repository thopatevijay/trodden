import type { KeyboardEvent } from 'react';

const FOCUSABLE = 'button:not([disabled]), a[href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex="0"]';

/**
 * Keeps Tab and Shift+Tab inside a dialog or confirm; Esc calls `onClose` unless it is null (e.g.
 * while submitting). Every popover, dialog and confirm uses it (M3-09: focus trap and return).
 */
export function trapKeys(e: KeyboardEvent<HTMLElement>, onClose: (() => void) | null): void {
  if (e.key === 'Escape') {
    e.stopPropagation();
    onClose?.();
    return;
  }
  if (e.key !== 'Tab') return;
  const items = [...e.currentTarget.querySelectorAll<HTMLElement>(FOCUSABLE)];
  const first = items[0];
  const last = items[items.length - 1];
  if (first === undefined || last === undefined) return;
  if (e.shiftKey && (document.activeElement === first || document.activeElement === e.currentTarget || !items.includes(document.activeElement as HTMLElement))) {
    e.preventDefault();
    last.focus();
  } else if (!e.shiftKey && (document.activeElement === last || !items.includes(document.activeElement as HTMLElement))) {
    e.preventDefault();
    first.focus();
  }
}

/**
 * Focus return for a confirm whose trigger is re-rendered when it closes: the trigger carries
 * `data-return-focus={key}`, and after the cancel re-renders the page, focus goes back to it.
 */
export function cancelAndReturn(key: string, onCancel: () => void): () => void {
  return () => {
    onCancel();
    setTimeout(() => document.querySelector<HTMLElement>(`[data-return-focus="${key}"]`)?.focus(), 0);
  };
}
