// @vitest-environment jsdom
import { act, cleanup, fireEvent, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { t } from '../i18n';
import { previewApp } from '../previewApp';
import { renderScreen, settle } from './axe';

afterEach(cleanup);

/** Waits out the deferred focus return (setTimeout 0) and React's re-render. */
const flush = async () => {
  await act(() => new Promise((r) => setTimeout(r, 0)));
  await settle();
};

/** Tab from the last focusable wraps to the first, Shift+Tab from the first to the last. */
function expectTrapped(dialog: HTMLElement): void {
  const items = [...dialog.querySelectorAll<HTMLElement>('button:not([disabled]), a[href], input:not([disabled]), textarea:not([disabled]), [tabindex="0"]')];
  const first = items[0]!;
  const last = items[items.length - 1]!;
  last.focus();
  fireEvent.keyDown(last, { key: 'Tab' });
  expect(document.activeElement).toBe(first);
  fireEvent.keyDown(first, { key: 'Tab', shiftKey: true });
  expect(document.activeElement).toBe(last);
}

describe('popovers, dialogs and confirms: focus moves in, Tab stays inside, Esc returns focus (M3-09)', () => {
  it('drift confirm', async () => {
    await renderScreen(previewApp('?state=drift-open'));
    const trigger = screen.getAllByRole('button', { name: t('drift.action.reconfirm', { version: 1 }) })[0]!;
    trigger.focus();
    fireEvent.click(trigger);
    await settle();
    const dialog = screen.getByRole('alertdialog');
    expect(dialog.contains(document.activeElement)).toBe(true);
    expectTrapped(dialog);
    fireEvent.keyDown(dialog, { key: 'Escape' });
    await flush();
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(document.activeElement?.textContent).toBe(t('drift.action.reconfirm', { version: 1 }));
  });

  it('SOP replace confirm (focus used to stay on the page body)', async () => {
    await renderScreen(previewApp('?state=draft-refund&sop=populated'));
    fireEvent.click(screen.getByRole('tab', { name: new RegExp(t('draft.tab.sop')) }));
    await settle();
    fireEvent.click(screen.getByRole('button', { name: t('sop.paste.replace') }));
    await settle();
    const dialog = screen.getByRole('alertdialog');
    expect(document.activeElement?.textContent).toBe(t('sop.replace.confirmTitle'));
    expectTrapped(dialog);
    fireEvent.keyDown(dialog, { key: 'Escape' });
    await flush();
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(document.activeElement?.textContent).toBe(t('sop.paste.replace'));
  });

  it('sample remove confirm (Esc and Cancel return to Remove)', async () => {
    await renderScreen(previewApp('?page=admin&state=ready'));
    fireEvent.click(screen.getByRole('button', { name: t('admin.sample.remove') }));
    await settle();
    const dialog = screen.getByRole('alertdialog');
    expect(document.activeElement?.textContent).toBe(t('admin.sample.removeConfirm.title'));
    expectTrapped(dialog);
    fireEvent.keyDown(dialog, { key: 'Escape' });
    await flush();
    expect(document.activeElement?.textContent).toBe(t('admin.sample.remove'));
    fireEvent.click(screen.getByRole('button', { name: t('admin.sample.remove') }));
    await settle();
    fireEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: t('common.cancel') }));
    await flush();
    expect(document.activeElement?.textContent).toBe(t('admin.sample.remove'));
  });

  it('approve dialog and evidence popover trap Tab', async () => {
    await renderScreen(previewApp('?state=draft-refund'), [t('draft.approve', { version: 1 })]);
    expectTrapped(screen.getByRole('dialog'));
    cleanup();
    await renderScreen(previewApp('?state=draft-refund'), [new RegExp(t('evidence.badgeAria', { n: 50, total: 50 }).replace(/[.]/g, '\\.'))]);
    expectTrapped(screen.getByRole('dialog'));
  });

  it('step actions disclosure: Esc closes it and returns focus to Actions', async () => {
    await renderScreen(previewApp('?state=draft-refund'));
    const trigger = screen.getAllByRole('button', { name: /^Actions for step/ })[0]!;
    fireEvent.click(trigger);
    const item = screen.getByRole('button', { name: t('path.action.editWording') });
    item.focus();
    fireEvent.keyDown(item, { key: 'Escape' });
    expect(trigger.getAttribute('aria-expanded')).toBe('false');
    expect(document.activeElement).toBe(trigger);
  });

  it('a read-only viewer gets no approve bar (BL-01 7691604537, draft-review.md)', async () => {
    await renderScreen(previewApp('?state=draft-readonly'));
    expect(screen.getByRole('heading', { level: 1 })).toBeTruthy();
    expect(screen.queryByRole('button', { name: t('draft.approve', { version: 1 }) })).toBeNull();
    expect(document.querySelector('.approve-bar')).toBeNull();
  });
});
