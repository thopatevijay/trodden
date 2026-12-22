// @vitest-environment jsdom
/**
 * M4-07 polish: the shared confirm modal (focus trap, Esc, focus return), the flag, the global
 * kill-switch banner on every Trodden screen, the approve dialog's footer order, the one focus-ring
 * colour, and tokens.md §4 icons on every badge and message.
 */
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { FLAG_MS, FlagHost, useFlag } from '../components/Flag';
import { ModalConfirm } from '../components/ModalConfirm';
import { t } from '../i18n/t';
import { previewApp } from '../previewApp';
import { renderScreen, settle } from './axe';
import { SCREENS } from './screens';

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

function Harness({ busy = false }: { busy?: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>Open</button>
      {open && <ModalConfirm title="Pause?" body="Agents stop." busy={busy} primary={{ label: 'Pause', onClick: () => setOpen(false), danger: true }} onCancel={() => setOpen(false)} />}
    </>
  );
}

describe('ModalConfirm (components.md §12)', () => {
  it('is modal, traps Tab, Esc cancels and focus returns to the trigger; the footer is Cancel then the action', () => {
    render(<Harness />);
    const trigger = screen.getByRole('button', { name: 'Open' });
    trigger.focus();
    fireEvent.click(trigger);
    const dialog = screen.getByRole('alertdialog', { name: 'Pause?' });
    expect(dialog.getAttribute('aria-modal')).toBe('true');
    expect(document.activeElement?.textContent).toBe('Pause?'); // the title, never the primary
    const [cancel, primary] = within(dialog).getAllByRole('button');
    expect(cancel?.textContent).toBe(t('common.cancel'));
    expect(primary?.textContent).toBe('Pause');
    primary?.focus();
    fireEvent.keyDown(primary as HTMLElement, { key: 'Tab' });
    expect(document.activeElement).toBe(cancel);
    fireEvent.keyDown(cancel as HTMLElement, { key: 'Tab', shiftKey: true });
    expect(document.activeElement).toBe(primary);
    fireEvent.keyDown(dialog, { key: 'Escape' });
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(document.activeElement).toBe(trigger);
  });

  it('opens level with its trigger and stays inside the frame (v1.0.4: auto-height Custom UI frames)', () => {
    const tall = vi.spyOn(window, 'innerHeight', 'get').mockReturnValue(3000);
    render(<Harness />);
    const trigger = screen.getByRole('button', { name: 'Open' });
    const at = (top: number) => vi.spyOn(trigger, 'getBoundingClientRect').mockReturnValue({ top, height: 40, bottom: top + 40, left: 0, right: 80, width: 80, x: 0, y: top, toJSON: () => ({}) });
    at(1800);
    trigger.focus();
    fireEvent.click(trigger);
    const dialog = screen.getByRole('alertdialog');
    expect(dialog.classList.contains('is-anchored')).toBe(true);
    expect(dialog.style.getPropertyValue('--modal-top')).toBe('1820px');
    expect(document.activeElement?.textContent).toBe('Pause?');
    fireEvent.keyDown(dialog, { key: 'Escape' });
    expect(document.activeElement).toBe(trigger);
    // A trigger at the very bottom: the dialog is kept 16 px inside the frame, never below it.
    at(2990);
    fireEvent.click(trigger);
    expect(screen.getByRole('alertdialog').style.getPropertyValue('--modal-top')).toBe('2984px');
    fireEvent.keyDown(screen.getByRole('alertdialog'), { key: 'Escape' });
    // A trigger at the very top: 16 px from the top edge.
    at(-50);
    fireEvent.click(trigger);
    expect(screen.getByRole('alertdialog').style.getPropertyValue('--modal-top')).toBe('16px');
    tall.mockRestore();
  });

  it('without a trigger to measure, it stays centred over the scrim (the stylesheet default)', () => {
    render(<ModalConfirm title="Pause?" body="Agents stop." primary={{ label: 'Pause', onClick: () => undefined }} onCancel={() => undefined} />);
    expect(screen.getByRole('alertdialog').classList.contains('is-anchored')).toBe(false);
  });

  it('while submitting, Esc does nothing and Cancel is disabled', () => {
    render(<Harness busy />);
    fireEvent.click(screen.getByRole('button', { name: 'Open' }));
    const dialog = screen.getByRole('alertdialog');
    fireEvent.keyDown(dialog, { key: 'Escape' });
    expect(screen.getByRole('alertdialog')).toBeTruthy();
    expect(within(dialog).getByRole<HTMLButtonElement>('button', { name: t('common.cancel') }).disabled).toBe(true);
  });
});

function FlagDemo() {
  const { flag, show, dismiss } = useFlag();
  return (
    <>
      <button type="button" onClick={() => show({ title: 'v1 approved', body: 'Agents now get v1.' })}>Approve</button>
      <FlagHost flag={flag} onDismiss={dismiss} />
    </>
  );
}

describe('Flag (@atlaskit/flag pattern)', () => {
  it('announces politely, has the success icon and Dismiss, and clears itself', () => {
    vi.useFakeTimers();
    render(<FlagDemo />);
    fireEvent.click(screen.getByRole('button', { name: 'Approve' }));
    const region = screen.getByRole('status');
    expect(region.textContent).toContain('v1 approved');
    expect(region.querySelector('[data-glyph="check-circle"]')).not.toBeNull();
    fireEvent.click(screen.getByRole('button', { name: t('common.dismiss') }));
    expect(region.textContent).toBe('');
    fireEvent.click(screen.getByRole('button', { name: 'Approve' }));
    act(() => void vi.advanceTimersByTime(FLAG_MS));
    expect(region.textContent).toBe('');
  });
});

const banner = (): HTMLElement | null => screen.queryByText(t('common.killSwitch.banner'));

describe('kill-switch banner (admin.md "Kill switch on")', () => {
  it.each([
    ['project page', '?state=list', []],
    ['draft review', '?state=draft-refund', []],
    ['history', '?state=draft-refund', [t('history.open')]],
  ] as const)('%s: shown when the switch is on, hidden when off', async (_name, search, press) => {
    await renderScreen(previewApp(`${search}&paused=on`), press);
    expect(banner()).not.toBeNull();
    expect(banner()?.closest('[role="region"]')?.querySelector('[data-glyph="power-plug"]')).not.toBeNull();
    cleanup();
    await renderScreen(previewApp(search), press);
    expect(banner()).toBeNull();
  });

  it('admin page: the banner follows the saved switch', async () => {
    await renderScreen(previewApp('?page=admin&state=ready&kill=on'));
    expect(banner()).not.toBeNull();
    cleanup();
    await renderScreen(previewApp('?page=admin&state=ready&kill=off'));
    expect(banner()).toBeNull();
  });

  it('issue panel: the paused notice above Agents when on, nothing when off', async () => {
    await renderScreen(previewApp('?state=panel-approved&paused=on'));
    expect(screen.getByText(t('issuePanel.paused'))).toBeTruthy();
    cleanup();
    await renderScreen(previewApp('?state=panel-approved'));
    expect(screen.queryByText(t('issuePanel.paused'))).toBeNull();
  });
});

describe('approve dialog footer: Tab order matches the visual order (Cancel, then Approve)', () => {
  it('lists Cancel before the primary in the DOM, and shows no disabled primary while loading', async () => {
    await renderScreen(previewApp('?state=draft-refund'), [t('draft.approve', { version: 1 })]);
    const dialog = screen.getByRole('dialog');
    const footer = dialog.querySelector('.dialog-footer') as HTMLElement;
    expect([...footer.querySelectorAll('button')].map((b) => b.textContent)).toEqual([t('common.cancel'), t('approve.confirm', { version: 1 })]);
    cleanup();
    await renderScreen(previewApp('?state=draft-approve-loading'), [t('draft.approve', { version: 1 })]);
    expect(screen.getByRole('dialog').querySelectorAll('.dialog-footer .button-primary')).toHaveLength(0);
  });
});

describe('one focus ring (7704107095 item 1)', () => {
  it('every outline colour in styles.css is color.border.focused, and the shared rule pins it', () => {
    const css = readFileSync(join(__dirname, '../styles.css'), 'utf8');
    const colours = [...css.matchAll(/outline(?:-color)?:\s*([^;}]+)/g)].map((m) => m[1] ?? '').filter((v) => !/^(none|-?\d+px)$/.test(v.trim()) && !/^\d+px solid var\(--ds-border-focused/.test(v.trim()) && !/^var\(--ds-border-focused/.test(v.trim()));
    expect(colours).toEqual([]);
    expect(css).toMatch(/outline-color: var\(--ds-border-focused, #388BFF\) !important/);
  });
});

describe('tokens.md §4 icons on every screen', () => {
  it.each(SCREENS.map((c) => [`${c.screen} · ${c.state}`, c] as const))('%s: every badge and message carries a core icon; no dot badges', async (_name, c) => {
    await renderScreen(previewApp(c.search), c.press?.() ?? []);
    await settle();
    // The admin Teamwork Graph block is covered too, since its chip moved to the shared Badge (BL-01 7792307192).
    const mine = (sel: string): Element[] => [...document.querySelectorAll(sel)];
    expect(mine('.badge-icon')).toHaveLength(0);
    for (const b of mine('.badge')) expect(b.querySelector('[data-glyph]'), b.textContent ?? '').not.toBeNull();
    for (const m of mine('.message:not(.message-neutral)')) expect(m.querySelector(':scope > [data-glyph]'), m.textContent ?? '').not.toBeNull();
  });
});
