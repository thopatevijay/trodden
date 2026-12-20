// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import axe from 'axe-core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { t } from '../../i18n/t';
import { AUTO_RETRY_DELAYS_MS } from '../../components/useAutoRetry';
import { POLL_MS, SETUP_POLL_MS, TwgBlock, type RetryAllResponse, type TwgApi, type TwgCounts, type TwgStatusResponse } from './TwgBlock';

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const COUNTS: TwgCounts = { published: 1, pending: 2, failed: 1 };
const ready = (connection: 'connected' | 'not_connected', counts: TwgCounts = COUNTS): TwgStatusResponse => ({ state: 'ready', connection, counts });

function apiFor(statuses: (TwgStatusResponse | Error | 'never')[], retry: () => Promise<RetryAllResponse> = () => Promise.resolve({ ok: true, queued: 3 })) {
  let i = 0;
  const calls = { status: 0, retry: 0 };
  const api: TwgApi = {
    status: () => {
      calls.status += 1;
      const s = statuses[Math.min(i++, statuses.length - 1)];
      if (s === 'never') return new Promise(() => undefined);
      return s instanceof Error || s === undefined ? Promise.reject(s ?? new Error('none')) : Promise.resolve(s);
    },
    retryAll: () => ((calls.retry += 1), retry()),
  };
  return { api, calls };
}

const flush = () => act(() => Promise.resolve());
const advance = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
const retryButton = () => screen.queryByRole('button', { name: t('admin.twg.retryAll') });
const seriousOrCritical = async (el: Element) => (await axe.run(el)).violations.filter((v) => v.impact === 'serious' || v.impact === 'critical');

describe('TwgBlock (M4-08)', () => {
  it('not connected: status, body, the how-to steps 1 to 3 in order, the counts, and no Retry', async () => {
    const { api } = apiFor([ready('not_connected')]);
    const { container } = render(<TwgBlock api={api} />);
    await flush();
    expect(screen.getByRole('heading', { level: 2, name: t('admin.twg.title') })).toBeTruthy();
    expect(screen.getByText(t('status.notConnected'))).toBeTruthy();
    expect(screen.getByText(t('admin.twg.notConnected.body'))).toBeTruthy();
    expect(screen.getByText(t('admin.twg.howTo')).tagName).toBe('SUMMARY');
    // An open/closed cue, as on the history how-to (BL-01 7791574737 item 1).
    expect(container.querySelector('.twg-howto summary [data-glyph="chevron-right"]')).not.toBeNull();
    expect([...container.querySelectorAll('.twg-howto ol li')].map((li) => li.textContent)).toEqual([t('admin.twg.step1'), t('admin.twg.step2'), t('admin.twg.step3')]);
    expect([...container.querySelectorAll('.twg-count')].map((c) => `${c.querySelector('dt')?.textContent}=${c.querySelector('dd')?.textContent}`)).toEqual([`${t('admin.twg.published')}=1`, `${t('admin.twg.pending')}=2`, `${t('admin.twg.failed')}=1`]);
    expect(retryButton()).toBeNull();
    expect(await seriousOrCritical(container)).toEqual([]);
  });

  it('connected: status, body, no how-to, and Retry all beside the counts when anything is pending or failed', async () => {
    const { api } = apiFor([ready('connected')]);
    const { container } = render(<TwgBlock api={api} />);
    await flush();
    expect(screen.getByText(t('status.connected'))).toBeTruthy();
    expect(screen.getByText(t('admin.twg.connected.body'))).toBeTruthy();
    expect(screen.queryByText(t('admin.twg.howTo'))).toBeNull();
    expect(retryButton()?.closest('.twg-counts-row')).toBeTruthy();
    expect(await seriousOrCritical(container)).toEqual([]);
  });

  it('connected with everything published: no Retry', async () => {
    const { api } = apiFor([ready('connected', { published: 3, pending: 0, failed: 0 })]);
    render(<TwgBlock api={api} />);
    await flush();
    expect(retryButton()).toBeNull();
  });

  it('loading: a skeleton, busy', async () => {
    const { api } = apiFor(['never']);
    const { container } = render(<TwgBlock api={api} />);
    expect(container.querySelector('.twg-skeleton[aria-busy="true"] .skeleton')).toBeTruthy();
    expect(await seriousOrCritical(container)).toEqual([]);
  });

  it('error: once the automatic retries run out, an error block with Try again, which reloads', async () => {
    vi.useFakeTimers();
    const failures = AUTO_RETRY_DELAYS_MS.map(() => new Error('boom'));
    const { api, calls } = apiFor([new Error('boom'), ...failures, ready('connected')]);
    const { container } = render(<TwgBlock api={api} />);
    for (const [i, ms] of AUTO_RETRY_DELAYS_MS.entries()) {
      await advance(0);
      expect(screen.queryByText(t('admin.twg.error'))).toBeNull();
      expect(container.querySelector('.twg-skeleton[aria-busy="true"]')).toBeTruthy();
      // Past 2 s the retries say the wait is slow, as the Health panel does (admin.md Loading).
      if (i > 0) expect(screen.getByRole('status').textContent).toBe(t('common.loading.slow'));
      await advance(ms);
    }
    await advance(0);
    expect(calls.status).toBe(1 + AUTO_RETRY_DELAYS_MS.length);
    expect(screen.getByText(t('admin.twg.error'))).toBeTruthy();
    vi.useRealTimers();
    expect(await seriousOrCritical(container)).toEqual([]);
    fireEvent.click(screen.getByRole('button', { name: t('common.retry') }));
    await flush();
    expect(calls.status).toBe(2 + AUTO_RETRY_DELAYS_MS.length);
    expect(screen.getByText(t('status.connected'))).toBeTruthy();
  });

  it('recovers by itself on a fresh install: error, setting up, then ready, with no red block and no click (M4-GATE #51)', async () => {
    vi.useFakeTimers();
    const { api, calls } = apiFor([{ state: 'error', reason: 'setup' }, { state: 'setting_up' }, { state: 'setting_up' }, ready('not_connected')]);
    render(<TwgBlock api={api} />);
    await advance(0);
    expect(screen.queryByText(t('admin.twg.error'))).toBeNull();
    await advance(AUTO_RETRY_DELAYS_MS[0] ?? 0);
    expect(calls.status).toBe(2);
    expect(screen.getByText(t('common.settingUp'))).toBeTruthy();
    await advance(SETUP_POLL_MS);
    expect(calls.status).toBe(3);
    await advance(SETUP_POLL_MS);
    expect(calls.status).toBe(4);
    expect(screen.getByText(t('status.notConnected'))).toBeTruthy();
    expect(screen.queryByText(t('admin.twg.error'))).toBeNull();
    // Ready ends the polling.
    await advance(60_000);
    expect(calls.status).toBe(4);
  });

  it('a non-admin (not found) renders nothing', async () => {
    const { api } = apiFor([{ ok: false, error: 'not_found' }]);
    const { container } = render(<TwgBlock api={api} />);
    await flush();
    expect(container.innerHTML).toBe('');
  });

  it('Retry all: idle → queued (announced, disabled) until the counts change, then idle', async () => {
    vi.useFakeTimers();
    const moved: TwgCounts = { published: 3, pending: 0, failed: 1 };
    const { api, calls } = apiFor([ready('connected'), ready('connected'), ready('connected', moved)]);
    const { container } = render(<TwgBlock api={api} />);
    await flush();
    fireEvent.click(retryButton() as HTMLElement);
    await flush();
    expect(calls.retry).toBe(1);
    const queued = screen.getByRole<HTMLButtonElement>('button', { name: t('admin.twg.queued') });
    expect(queued.disabled).toBe(true);
    expect(screen.getByRole('status').textContent).toBe(t('admin.twg.queuedBody', { count: 3 }));
    // First re-read: same counts, still queued.
    await act(async () => { await vi.advanceTimersByTimeAsync(POLL_MS); });
    expect(screen.getByRole('button', { name: t('admin.twg.queued') })).toBeTruthy();
    // Second re-read: the counts moved, back to idle with the new numbers.
    await act(async () => { await vi.advanceTimersByTimeAsync(POLL_MS); });
    expect(calls.status).toBe(3);
    expect(retryButton()).toBeTruthy();
    expect(container.querySelector('.twg-count dd')?.textContent).toBe('3');
  });

  it('the queued state has no serious or critical axe violations', async () => {
    const { api } = apiFor([ready('connected')]);
    const { container } = render(<TwgBlock api={api} />);
    await flush();
    fireEvent.click(retryButton() as HTMLElement);
    await flush();
    expect(screen.getByRole('button', { name: t('admin.twg.queued') })).toBeTruthy();
    expect(await seriousOrCritical(container)).toEqual([]);
  });

  it('Retry all failed: an alert, and the button is offered again', async () => {
    const { api } = apiFor([ready('connected')], () => Promise.reject(new Error('down')));
    const { container } = render(<TwgBlock api={api} />);
    await flush();
    fireEvent.click(retryButton() as HTMLElement);
    await flush();
    expect(screen.getByRole('alert').textContent).toBe(t('admin.twg.retryError'));
    expect((retryButton() as HTMLButtonElement).disabled).toBe(false);
    expect(await seriousOrCritical(container)).toEqual([]);
  });

  it('Retry all refused as not connected: says so', async () => {
    const { api } = apiFor([ready('connected')], () => Promise.resolve({ ok: false, error: 'not_connected' }));
    render(<TwgBlock api={api} />);
    await flush();
    fireEvent.click(retryButton() as HTMLElement);
    await flush();
    expect(screen.getByRole('alert').textContent).toBe(t('admin.twg.retryNotConnected'));
  });
});
