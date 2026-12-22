// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import axe from 'axe-core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { t } from '../../i18n/t';
import { SampleWorkspace, POLL_MS } from './SampleWorkspace';
import type { SampleApi, SampleResponse } from './sampleApi';

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const never = <T,>() => new Promise<T>(() => undefined);

function apiFor(status: SampleResponse | (() => Promise<SampleResponse>), overrides: Partial<SampleApi> = {}) {
  const calls: string[] = [];
  const answer = typeof status === 'function' ? status : () => Promise.resolve(status);
  const track = (name: string, fn: () => Promise<SampleResponse>) => () => (calls.push(name), fn());
  const api: SampleApi = {
    status: track('status', answer),
    load: track('load', never),
    resume: track('resume', never),
    remove: track('remove', never),
    adopt: track('adopt', never),
    simulate: track('simulate', never),
    openProject: (key) => (calls.push(`open:${key}`), Promise.resolve()),
    ...overrides,
  };
  return { api, calls };
}

async function expectAccessible(container: HTMLElement): Promise<void> {
  const result = await axe.run(container, { resultTypes: ['violations'] });
  expect(result.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => `${v.id}: ${v.help}`)).toEqual([]);
}

const flush = () => act(() => Promise.resolve());

async function show(status: SampleResponse | (() => Promise<SampleResponse>), overrides: Partial<SampleApi> = {}) {
  const made = apiFor(status, overrides);
  const view = render(<SampleWorkspace api={made.api} />);
  await flush();
  return { ...made, ...view };
}

describe('SampleWorkspace states (admin.md)', () => {
  it('loading: header and skeletons', async () => {
    const { container } = await show(never);
    expect(screen.getByRole('heading', { level: 1, name: t('admin.title') })).toBeTruthy();
    // The same h2 style as the other admin sections (health, kill switch).
    expect(screen.getByRole('heading', { level: 2, name: t('admin.sample.title') }).className).toBe('section-heading');
    expect(container.querySelectorAll('.skeleton')).toHaveLength(3); // text lines, then the button row
    await expectAccessible(container);
  });

  it('none: the empty state with "Load sample" as the only primary action', async () => {
    const { container, calls } = await show({ ok: true, state: 'none' });
    expect(screen.getByText(t('admin.sample.empty.title'))).toBeTruthy();
    expect(screen.getByText(t('admin.sample.empty.body'))).toBeTruthy();
    expect(container.querySelectorAll('.button-primary')).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: t('admin.sample.load') }));
    expect(calls).toContain('load');
    await expectAccessible(container);
  });

  it('seeding: determinate progress "23 of 52", the safe-to-leave note, and polling every 2 s', async () => {
    vi.useFakeTimers();
    const { container, calls } = await show({ ok: true, state: 'seeding', key: 'TROD', done: 23, total: 52 });
    const label = t('admin.sample.seeding', { done: 23, total: 52 });
    expect(label).toBe('Creating sample cases: 23 of 52');
    expect(screen.getByLabelText(label).getAttribute('value')).toBe('23');
    expect(screen.getByText(t('admin.sample.seedingNote'))).toBeTruthy();
    expect(screen.queryAllByRole('button')).toEqual([]);
    await act(async () => {
      vi.advanceTimersByTime(POLL_MS);
      await Promise.resolve();
    });
    expect(calls.filter((c) => c === 'status').length).toBeGreaterThanOrEqual(2);
    vi.useRealTimers();
    await expectAccessible(container);
  });

  it('ready: count, key and the sample badge; Remove asks first and names the key', async () => {
    const { container, calls } = await show({ ok: true, state: 'ready', key: 'TROD', cases: 50, workType: 'Refund over policy limit', simulation: { available: true, size: 10, skips: 6, batch: null } });
    expect(screen.getByText(t('admin.sample.ready', { workType: 'Refund over policy limit', key: 'TROD', count: 50 }), { exact: false })).toBeTruthy();
    expect(screen.getByText(t('common.sampleData'))).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: t('admin.sample.open') }));
    expect(calls).toContain('open:TROD');
    fireEvent.click(screen.getByRole('button', { name: t('admin.sample.remove') }));
    const dialog = screen.getByRole('alertdialog', { name: t('admin.sample.removeConfirm.title') });
    expect(dialog.textContent).toContain('TROD');
    expect(document.activeElement?.textContent).toBe(t('admin.sample.removeConfirm.title'));
    await expectAccessible(container);
    expect(dialog.getAttribute('aria-modal')).toBe('true');
    fireEvent.click(within(dialog).getByRole('button', { name: t('common.cancel') }));
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole('button', { name: t('admin.sample.remove') })); // focus returns to the trigger
    fireEvent.click(screen.getByRole('button', { name: t('admin.sample.remove') }));
    fireEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: t('admin.sample.removeConfirm.action') }));
    expect(calls).toContain('remove');
  });

  it('failed while seeding: the reason, "Resume" (primary) and "Remove sample"', async () => {
    const { container, calls } = await show({ ok: true, state: 'failed', key: 'TROD', done: 23, total: 52, reason: 'rate_limited', during: 'seeding' });
    expect(screen.getByRole('alert').textContent).toContain(t('admin.sample.failed.title'));
    expect(screen.getByText(t('admin.sample.failed.reason', { done: 23, total: 52, reason: t('admin.sample.failed.reasonJira') }))).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: t('admin.sample.resume') }));
    expect(calls).toContain('resume');
    await expectAccessible(container);
  });

  it('failed while removing because of foreign items: explains and offers to try again', async () => {
    await show({ ok: true, state: 'failed', key: 'TROD', done: 0, total: 17, reason: 'foreign_items', during: 'removing' });
    expect(screen.getByText(t('admin.sample.failed.removeTitle'))).toBeTruthy();
    expect(screen.getByText(t('admin.sample.failed.reasonForeign', { key: 'TROD' }))).toBeTruthy();
    expect(screen.getByRole('button', { name: t('admin.sample.retryRemove') })).toBeTruthy();
  });

  it('removing: progress with counts, actions hidden', async () => {
    const { container } = await show({ ok: true, state: 'removing', key: 'TROD', done: 6, total: 17 });
    expect(screen.getByLabelText(t('admin.sample.removing', { done: 6, total: 17 }))).toBeTruthy();
    expect(screen.queryAllByRole('button')).toEqual([]);
    await expectAccessible(container);
  });

  it('removed: confirmation and "Load sample" again', async () => {
    const { container } = await show({ ok: true, state: 'removed', key: 'TROD' });
    expect(screen.getByText(t('admin.sample.removed.body', { key: 'TROD' }))).toBeTruthy();
    expect(screen.getByRole('button', { name: t('admin.sample.load') })).toBeTruthy();
    await expectAccessible(container);
  });

  it('previous install: Adopt or Delete (danger confirm naming the key); unfinished cannot be adopted', async () => {
    const { container, calls } = await show({ ok: true, state: 'previous', key: 'TROD', canAdopt: true });
    expect(screen.getByText(t('admin.sample.previous.body', { key: 'TROD' }))).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: t('admin.sample.deletePrevious') }));
    expect(screen.getByRole('alertdialog', { name: t('admin.sample.deleteConfirm.title', { key: 'TROD' }) })).toBeTruthy();
    await expectAccessible(container);
    fireEvent.click(screen.getByRole('button', { name: t('common.cancel') }));
    fireEvent.click(screen.getByRole('button', { name: t('admin.sample.adopt') }));
    expect(calls).toContain('adopt');
    cleanup();
    const again = await show({ ok: true, state: 'previous', key: 'TROD', canAdopt: true });
    fireEvent.click(screen.getByRole('button', { name: t('admin.sample.deletePrevious') }));
    fireEvent.click(screen.getByRole('button', { name: t('admin.sample.deleteConfirm.action', { key: 'TROD' }) }));
    expect(again.calls).toContain('remove');
    cleanup();
    await show({ ok: true, state: 'previous', key: 'TROD', canAdopt: false });
    expect(screen.queryByRole('button', { name: t('admin.sample.adopt') })).toBeNull();
  });

  it('error: the page error block with retry; not a site admin: not found; setting up', async () => {
    const { calls } = await show(() => Promise.reject(new Error('down')));
    expect(screen.getByText(t('admin.error.title'))).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: t('common.retry') }));
    expect(calls.filter((c) => c === 'status')).toHaveLength(2);
    cleanup();
    await show({ ok: false, error: 'not_found' });
    expect(screen.getByText(t('common.notFound.title'))).toBeTruthy();
    cleanup();
    await show({ ok: false, error: 'setting_up' });
    expect(screen.getByText(t('common.settingUp'))).toBeTruthy();
  });

  it('a refused load shows the manual-steps message and keeps the page usable', async () => {
    await show({ ok: true, state: 'none' }, { load: () => Promise.resolve({ ok: false, error: 'not_allowed' }) });
    fireEvent.click(screen.getByRole('button', { name: t('admin.sample.load') }));
    await flush();
    expect(screen.getByText(t('admin.sample.error.notAllowed'))).toBeTruthy();
    expect(screen.getByRole('button', { name: t('admin.sample.load') })).toBeTruthy();
  });
});

describe('v1.0.4: the seed failures name their cause (ADR-0021, 2026-12-22)', () => {
  const failed = (reason: string, detail?: object): SampleResponse => ({ ok: true, state: 'failed', key: 'TROD', done: 0, total: 52, reason, during: 'seeding', ...(detail === undefined ? {} : { detail }) }) as SampleResponse;
  const line = (reason: string): string => t('admin.sample.failed.reason', { done: 0, total: 52, reason });

  it('a missing permission is named, with the role to grant it to and Resume as the next step', async () => {
    const { container } = await show(failed('missing_permission', { permissions: ['transition', 'comment'] }));
    const text = screen.getByRole('alert').textContent ?? '';
    expect(text).toContain(`${t('admin.sample.permission.transition')} and ${t('admin.sample.permission.comment')}`);
    expect(text).toContain('atlassian-addons-project-access');
    expect(text).toContain('TROD');
    expect(screen.getByRole('button', { name: t('admin.sample.resume') })).toBeTruthy();
    await expectAccessible(container);
  });

  it('a refused status change, a refused Team edit and other Jira errors show the HTTP status', async () => {
    await show(failed('transition_refused', { httpStatus: 400 }));
    expect(screen.getByText(line(t('admin.sample.failed.reasonTransitionRefused', { status: '400' })))).toBeTruthy();
    expect(screen.getByRole('alert').textContent).toContain('Jira refused a status change (400).');
    cleanup();
    await show(failed('edit_refused', { httpStatus: 400 }));
    expect(screen.getByText(line(t('admin.sample.failed.reasonEditRefused', { status: '400', key: 'TROD' })))).toBeTruthy();
    cleanup();
    await show(failed('other', { httpStatus: 503 }));
    expect(screen.getByText(line(t('admin.sample.failed.reasonOtherStatus', { status: '503' })))).toBeTruthy();
    cleanup();
    await show(failed('no_transition'));
    expect(screen.getByText(line(t('admin.sample.failed.reasonNoTransition', { key: 'TROD' })))).toBeTruthy();
    cleanup();
    // A workflow that isn't on the sample's statuses: says so, and that Remove then Load fixes it.
    await show(failed('workflow_mismatch'));
    expect(screen.getByRole('alert').textContent).toContain("TROD's workflow doesn't match the sample's statuses");
    expect(screen.getByRole('alert').textContent).toContain('Select Remove sample, then Load sample.');
  });

  it('without a detail, each falls back to a generic reason (an older server)', async () => {
    await show(failed('transition_refused'));
    expect(screen.getByText(line(t('admin.sample.failed.reasonOther')))).toBeTruthy();
  });
});

describe('v1.0.4: Remove opens its confirm at the trigger in a frame taller than the screen', () => {
  it('the dialog is placed level with "Remove sample", not in the middle of a 3,000 px frame', async () => {
    const tall = vi.spyOn(window, 'innerHeight', 'get').mockReturnValue(3000);
    await show({ ok: true, state: 'ready', key: 'TROD', cases: 50, workType: 'Refund over policy limit', simulation: { available: true, size: 10, skips: 6, batch: null } });
    const remove = screen.getByRole('button', { name: t('admin.sample.remove') });
    vi.spyOn(remove, 'getBoundingClientRect').mockReturnValue({ top: 2400, height: 32, bottom: 2432, left: 0, right: 100, width: 100, x: 0, y: 2400, toJSON: () => ({}) });
    remove.focus();
    fireEvent.click(remove);
    const dialog = screen.getByRole('alertdialog', { name: t('admin.sample.removeConfirm.title') });
    expect(dialog.classList.contains('is-anchored')).toBe(true);
    expect(dialog.style.getPropertyValue('--modal-top')).toBe('2416px');
    fireEvent.click(within(dialog).getByRole('button', { name: t('admin.sample.removeConfirm.action') }));
    tall.mockRestore();
  });
});
