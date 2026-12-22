// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import axe from 'axe-core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { t } from '../../../i18n/t';
import { POLL_MS, SampleWorkspace } from '../../../pages/admin/SampleWorkspace';
import type { SampleApi, SampleResponse, SimulationView } from '../../../pages/admin/sampleApi';
import { SimulateWork } from './SimulateWork';

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

async function expectAccessible(container: HTMLElement): Promise<void> {
  const result = await axe.run(container, { resultTypes: ['violations'] });
  expect(result.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => `${v.id}: ${v.help}`)).toEqual([]);
}

const available = (batch: Extract<SimulationView, { available: true }>['batch']): SimulationView => ({ available: true, size: 10, skips: 6, batch });
const NAME = new RegExp(`^(${t('admin.sample.simulate')}|${t('admin.sample.simulateResume')})$`);
const button = (): HTMLButtonElement => screen.getByRole<HTMLButtonElement>('button', { name: NAME });

describe('SimulateWork states (admin.md "Simulate new work")', () => {
  it('disabled before v1 is approved, with the visible reason as its description', async () => {
    const onSimulate = vi.fn();
    const { container } = render(<SimulateWork sampleKey="TROD" simulation={{ available: false, reason: 'no_version', size: 10, skips: 6 }} busy={false} onSimulate={onSimulate} />);
    expect(button().disabled).toBe(true);
    const reason = screen.getByText(t('admin.sample.simulateNeedsApproval'));
    const help = screen.getByText('Resolves 10 new sample refunds; 6 of them skip the legal check. Each one is then checked against the approved version.');
    expect(button().getAttribute('aria-describedby')).toBe(`${reason.id} ${help.id}`);
    fireEvent.click(button());
    expect(onSimulate).not.toHaveBeenCalled();
    await expectAccessible(container);
  });

  it('idle: the primary button with the one-line explanation "10 … 6 skip the legal check"', async () => {
    const onSimulate = vi.fn();
    const { container } = render(<SimulateWork sampleKey="TROD" simulation={available(null)} busy={false} onSimulate={onSimulate} />);
    expect(screen.getByText('Resolves 10 new sample refunds; 6 of them skip the legal check. Each one is then checked against the approved version.')).toBeTruthy();
    expect(button().className).toContain('button-primary');
    fireEvent.click(button());
    expect(onSimulate).toHaveBeenCalledTimes(1);
    await expectAccessible(container);
  });

  it('loading: progress "4 of 10" and the button disabled while the batch runs, no durations', async () => {
    const { container } = render(<SimulateWork sampleKey="TROD" simulation={available({ state: 'running', done: 4, total: 10, failed: null })} busy={false} onSimulate={vi.fn()} />);
    expect(screen.getByText(t('admin.sample.simulating', { done: 4, total: 10 }))).toBeTruthy();
    expect(container.querySelector('progress')?.getAttribute('value')).toBe('4');
    expect(button().disabled).toBe(true);
    expect(container.textContent).not.toMatch(/\d+\s*(s|sec|min|minutes?|hours?)\b/);
    await expectAccessible(container);
  });

  it('done: a result line, and the button starts the next batch', async () => {
    const onSimulate = vi.fn();
    const { container } = render(<SimulateWork sampleKey="TROD" simulation={available({ state: 'done', done: 10, total: 10, failed: null })} busy={false} onSimulate={onSimulate} />);
    expect(screen.getByText(t('admin.sample.simulated', { count: 10 }))).toBeTruthy();
    fireEvent.click(button());
    expect(onSimulate).toHaveBeenCalledTimes(1);
    await expectAccessible(container);
  });

  it('error: an alert with where it stopped and why, and "Resume simulating"', async () => {
    const onSimulate = vi.fn();
    const { container } = render(<SimulateWork sampleKey="TROD" simulation={available({ state: 'failed', done: 3, total: 10, failed: 'rate_limited' })} busy={false} onSimulate={onSimulate} />);
    expect(screen.getByRole('alert').textContent).toContain(t('admin.sample.failed.reasonJira'));
    expect(screen.getByRole('alert').textContent).toContain('3 of 10');
    expect(button().textContent).toBe(t('admin.sample.simulateResume'));
    fireEvent.click(button());
    expect(onSimulate).toHaveBeenCalledTimes(1);
    await expectAccessible(container);
  });

  it('error with a refused status change: the HTTP status in the reason (v1.0.4)', async () => {
    const { container } = render(<SimulateWork sampleKey="TROD" simulation={available({ state: 'failed', done: 3, total: 10, failed: 'transition_refused', detail: { httpStatus: 409 } })} busy={false} onSimulate={vi.fn()} />);
    expect(screen.getByRole('alert').textContent).toContain(t('admin.sample.failed.reasonTransitionRefused', { status: '409' }));
    await expectAccessible(container);
  });

  it('busy (another action in flight) disables the button', () => {
    render(<SimulateWork sampleKey="TROD" simulation={available(null)} busy onSimulate={vi.fn()} />);
    expect(button().disabled).toBe(true);
  });
});

describe('on the admin page', () => {
  const ready = (simulation: SimulationView): SampleResponse => ({ ok: true, state: 'ready', key: 'TROD', cases: 50, workType: 'Refund over policy limit', simulation });
  const never = <T,>() => new Promise<T>(() => undefined);
  const done = ready(available({ state: 'done', done: 10, total: 10, failed: null }));

  function apiWith(status: () => Promise<SampleResponse>, simulate: () => Promise<SampleResponse>): SampleApi {
    return { status, load: never, resume: never, remove: never, adopt: never, simulate, openProject: () => Promise.resolve() };
  }

  it('clicking calls sample.simulate, then polls every 2 s while the batch runs, and stops when it is done', async () => {
    vi.useFakeTimers();
    const answers = [ready(available({ state: 'running', done: 2, total: 10, failed: null })), done];
    const calls: string[] = [];
    const api = apiWith(
      () => (calls.push('status'), Promise.resolve(answers.shift() ?? done)),
      () => (calls.push('simulate'), Promise.resolve(ready(available({ state: 'running', done: 0, total: 10, failed: null })))),
    );
    const { container } = render(<SampleWorkspace api={api} />);
    await act(() => Promise.resolve());
    expect(screen.getByText(t('admin.sample.simulating', { done: 2, total: 10 }))).toBeTruthy();
    const live = container.querySelector('[aria-live="polite"]');
    await act(async () => void (await vi.advanceTimersByTimeAsync(POLL_MS)));
    expect(screen.getByText(t('admin.sample.simulated', { count: 10 }))).toBeTruthy();
    expect(live?.textContent).toBe(t('admin.sample.live.simulateFinished'));
    button().focus();
    fireEvent.click(button());
    await act(() => Promise.resolve());
    expect(calls).toEqual(['status', 'status', 'simulate']);
    expect(screen.getByText(t('admin.sample.simulating', { done: 0, total: 10 }))).toBeTruthy();
    // The pressed button is disabled now: focus moves to the progress block, and the start is announced.
    expect(document.activeElement).toBe(container.querySelector('.simulate .progress'));
    expect(live?.textContent).toBe(t('admin.sample.live.simulateStarted'));
    expect(screen.getByRole<HTMLButtonElement>('button', { name: t('admin.sample.remove') }).disabled).toBe(true);
    vi.useRealTimers();
    await expectAccessible(container);
  });

  it('a refusal (no approved version) shows its reason as an alert', async () => {
    render(<SampleWorkspace api={apiWith(() => Promise.resolve(ready(available(null))), () => Promise.resolve({ ok: false, error: 'no_version' }))} />);
    await act(() => Promise.resolve());
    fireEvent.click(button());
    await act(() => Promise.resolve());
    expect(screen.getByRole('alert').textContent).toBe(t('admin.sample.error.noVersion'));
  });
});
