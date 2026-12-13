import type { KeyboardEvent } from 'react';
import { t } from '../../i18n/t';
import type { ActorDisplay } from './procedureTypes';

const FOCUSABLE = 'button:not([disabled]), a[href], input:not([disabled]), select:not([disabled]), [tabindex="0"]';

/** Keeps Tab and Shift+Tab inside a dialog; Esc calls `onClose` unless it is null (e.g. while submitting). */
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
  if (e.shiftKey && (document.activeElement === first || document.activeElement === e.currentTarget)) {
    e.preventDefault();
    last.focus();
  } else if (!e.shiftKey && document.activeElement === last) {
    e.preventDefault();
    first.focus();
  }
}

/** A person as the privacy setting allows (ADR-0026): you, a name, a team, or a role. */
export function actorText(a: ActorDisplay): string {
  switch (a.kind) {
    case 'you':
      return t('common.you');
    case 'name':
      return a.name;
    case 'team':
      return a.team;
    case 'erased':
      return t('owner.erased');
    case 'role':
      return a.role === 'owner' ? t('common.roleOwner') : t('common.roleAdmin');
  }
}
