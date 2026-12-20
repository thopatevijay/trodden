// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import axe from 'axe-core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AdminApi, AdminHealth as Health, HealthReady } from '../api';
import { AUTO_RETRY_DELAYS_MS } from '../components/useAutoRetry';
import { AdminHealth } from './AdminHealth';

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const advance = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
const ERROR = "Couldn't load health.";

const ready: HealthReady = {
  state: 'ready',
  runs: [
    { runId: 'r1', projectId: '10214', workType: { id: '10002', name: 'Task' }, state: 'drafted', createdAt: Date.UTC(2026, 11, 12, 16, 0), collectMs: 820, mineMs: 3, labelMs: 1240, casesN: 60, tokens: 1500, errorCode: null, approvedN: null },
    { runId: 'r2', projectId: '10215', workType: { id: '10005', name: null }, state: 'failed', createdAt: Date.UTC(2026, 11, 12, 15, 0), collectMs: null, mineMs: null, labelMs: null, casesN: null, tokens: 0, errorCode: 'JIRA_RATE_LIMITED', approvedN: null },
  ],
  failures: { since: 0, total: 3, byCode: [{ code: 'rate_limited', count: 2 }, { code: 'weird_code', count: 1 }] },
  spend: { day: '2026-12-12', tokensIn: 51_400, tokensOut: 205, calls: 1, costUsd: 0.0262, cap: 400_000 },
  pending: 1,
  consoleUrl: 'https://developer.atlassian.com/console/myapps/x/',
};

const api = (answer: () => Promise<Health>): AdminApi & { opened: string[] } => {
  const opened: string[] = [];
  return { opened, adminHealth: answer, open: (url) => opened.push(url) };
};

async function expectAccessible(container: HTMLElement): Promise<void> {
  const result = await axe.run(container, { resultTypes: ['violations'] });
  expect(result.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => v.id)).toEqual([]);
}

describe('AdminHealth panel', () => {
  it('shows the four sections and the console link, with times in the viewer time zone', async () => {
    const a = api(() => Promise.resolve(ready));
    const { container } = render(<AdminHealth api={a} timeZone="Asia/Kolkata" />);
    expect(await screen.findByText('Task')).toBeTruthy();
    expect(screen.getByRole('heading', { level: 1, name: 'Trodden settings' })).toBeTruthy();
    for (const h of ['Recent runs', 'Failures in the last 24 hours', "Today's LLM use", 'Pending publications']) expect(screen.getByRole('heading', { level: 3, name: h })).toBeTruthy();
    for (const fact of ['60 cases', 'Read in 820 ms', 'Steps found in 3 ms', 'Wording suggested in 1,240 ms', '1,500 tokens']) expect(screen.getByText(fact)).toBeTruthy();
    expect(screen.getByText('Work type 10005')).toBeTruthy();
    expect(screen.getAllByText('Jira limited how fast Trodden could read')).toHaveLength(2);
    expect(screen.getByText('Other error (weird_code)')).toBeTruthy();
    expect(screen.getByText('3 failed runs')).toBeTruthy();
    expect(screen.getByText('51,605 of 400,000 tokens')).toBeTruthy();
    expect(screen.getByText(/about \$0\.03/)).toBeTruthy();
    // Says what it waits for, so a version held by a missing connection doesn't read as stuck (BL-01 7883511130).
    expect(screen.getByText('1 version waiting for Teamwork Graph')).toBeTruthy();
    // True whether or not Teamwork Graph is connected: the Health panel doesn't know the connection (ui-reviewer round 1).
    expect(screen.getByText(/^Versions publish once Teamwork Graph is connected, or on the next retry if it already is\. Rovo agents, MCP clients and skill\.md don't wait for it\.$/)).toBeTruthy();
    // 16:00 UTC shown as 21:30 in the viewer's Jira time zone (Asia/Kolkata), in the browser's locale.
    const kolkata = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Kolkata' }).format(ready.runs[0]?.createdAt);
    expect(kolkata).toMatch(/9:30|21:30/);
    // Shared `common.at` format: "{date} at {time}" (M4-07).
    const ms = ready.runs[0]?.createdAt;
    const date = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeZone: 'Asia/Kolkata' }).format(ms);
    const time = new Intl.DateTimeFormat(undefined, { timeStyle: 'short', timeZone: 'Asia/Kolkata' }).format(ms);
    expect(screen.getByText(`Started ${date} at ${time}`)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Open the developer console' }));
    expect(a.opened).toEqual([ready.consoleUrl]);
    await expectAccessible(container);
  });

  it('a run that a version was approved from shows "Approved vN", not "Draft" (BL-01 7700893272)', async () => {
    const approvedRun = { ...ready.runs[0], runId: 'r0', workType: { id: '10206', name: 'Refund over policy limit' }, approvedN: 1 } as HealthReady['runs'][number];
    const { container } = render(<AdminHealth api={api(() => Promise.resolve({ ...ready, runs: [approvedRun, ...ready.runs] }))} />);
    const item = (await screen.findByText('Refund over policy limit')).closest('li') as HTMLElement;
    expect(item.textContent).toContain('Approved v1');
    expect(item.textContent).not.toContain('Draft');
    // A drafted run with no version approved from it is still a draft.
    expect((screen.getByText('Task').closest('li') as HTMLElement).textContent).toContain('Draft');
    await expectAccessible(container);
  });

  it('empty: no runs yet, no failures, no LLM calls today, no pending publications', async () => {
    const { container } = render(<AdminHealth api={api(() => Promise.resolve({ ...ready, runs: [], failures: { since: 0, total: 0, byCode: [] }, spend: null, pending: 0 }))} />);
    expect(await screen.findByText('No runs yet.')).toBeTruthy();
    expect(screen.getByText('No failed runs in the last 24 hours.')).toBeTruthy();
    expect(screen.getByText('No LLM calls today')).toBeTruthy();
    expect(screen.getByText('None')).toBeTruthy();
    await expectAccessible(container);
  });

  it('loading shows a busy skeleton; once the automatic retries run out, error shows a retry that loads again', async () => {
    vi.useFakeTimers();
    const calls = vi.fn<() => Promise<Health>>(() => Promise.reject(new Error('down')));
    const { container } = render(<AdminHealth api={api(calls)} />);
    expect(container.querySelector('[aria-busy="true"]')).not.toBeNull();
    for (const ms of AUTO_RETRY_DELAYS_MS) {
      await advance(0);
      expect(screen.queryByText(ERROR)).toBeNull();
      await advance(ms);
    }
    await advance(0);
    expect(calls).toHaveBeenCalledTimes(1 + AUTO_RETRY_DELAYS_MS.length);
    expect(screen.getByText(ERROR)).toBeTruthy();
    vi.useRealTimers();
    await expectAccessible(container);
    calls.mockImplementation(() => Promise.resolve(ready));
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('Task')).toBeTruthy();
    expect(calls).toHaveBeenCalledTimes(2 + AUTO_RETRY_DELAYS_MS.length);
  });

  it('recovers by itself on a fresh install: an error answer, then a failed call, then ready, with no red panel and no click (M4-GATE #51)', async () => {
    vi.useFakeTimers();
    const answers: (Health | Error)[] = [{ state: 'error', reason: 'setup' }, new Error('cold start'), ready];
    const calls = vi.fn<() => Promise<Health>>(() => {
      const a = answers.shift() ?? ready;
      return a instanceof Error ? Promise.reject(a) : Promise.resolve(a);
    });
    const { container } = render(<AdminHealth api={api(calls)} embedded />);
    await advance(0);
    expect(screen.queryByText(ERROR)).toBeNull();
    expect(container.querySelector('[aria-busy="true"]')).not.toBeNull();
    await advance(AUTO_RETRY_DELAYS_MS[0] ?? 0);
    expect(calls).toHaveBeenCalledTimes(2);
    expect(screen.queryByText(ERROR)).toBeNull();
    await advance(AUTO_RETRY_DELAYS_MS[1] ?? 0);
    expect(calls).toHaveBeenCalledTimes(3);
    expect(screen.getByText('Task')).toBeTruthy();
    expect(screen.queryByText(ERROR)).toBeNull();
    // Ready ends the retries: nothing more is asked.
    await advance(60_000);
    expect(calls).toHaveBeenCalledTimes(3);
  });

  it('setting up, then ready: polls without a click (embedded renders nothing meanwhile)', async () => {
    vi.useFakeTimers();
    const answers: Health[] = [{ state: 'setting_up' }, { state: 'setting_up' }, ready];
    const calls = vi.fn<() => Promise<Health>>(() => Promise.resolve(answers.shift() ?? ready));
    render(<AdminHealth api={api(calls)} embedded />);
    await advance(0);
    expect(screen.queryByText('Task')).toBeNull();
    await advance(2_000);
    await advance(2_000);
    expect(calls).toHaveBeenCalledTimes(3);
    expect(screen.getByText('Task')).toBeTruthy();
  });

  it('not_found renders the not-found page; setting up renders the setting-up message', async () => {
    render(<AdminHealth api={api(() => Promise.resolve({ ok: false, error: 'not_found' }))} />);
    expect(await screen.findByText('Not found')).toBeTruthy();
    cleanup();
    render(<AdminHealth api={api(() => Promise.resolve({ state: 'setting_up' }))} />);
    expect(await screen.findByText('Setting up…')).toBeTruthy();
  });
});
