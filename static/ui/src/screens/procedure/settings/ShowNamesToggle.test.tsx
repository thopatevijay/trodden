// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import axe from 'axe-core';
import { afterEach, describe, expect, it } from 'vitest';
import en from '../../../i18n/en.json';
import { ShowNamesToggle, type ShowNamesApi, type ShowNamesResponse } from './ShowNamesToggle';

afterEach(cleanup);

/** An API whose answers the test releases by hand, so every intermediate state can be rendered. */
function controlledApi(initial: ShowNamesResponse | 'reject') {
  const pending: { resolve: (r: ShowNamesResponse) => void; reject: (e: Error) => void }[] = [];
  const calls: { method: 'get' | 'set'; args: unknown[] }[] = [];
  const api: ShowNamesApi = {
    get: (...args) => {
      calls.push({ method: 'get', args });
      return initial === 'reject' ? Promise.reject(new Error('down')) : Promise.resolve(initial);
    },
    set: (...args) => {
      calls.push({ method: 'set', args });
      return new Promise((resolve, reject) => pending.push({ resolve, reject }));
    },
  };
  return { api, calls, pending };
}

/** axe-core on the rendered container: no serious or critical violations. */
async function expectAccessible(container: HTMLElement): Promise<void> {
  const result = await axe.run(container, { resultTypes: ['violations'] });
  const bad = result.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical');
  expect(bad.map((v) => `${v.id}: ${v.help}`)).toEqual([]);
}

const flush = () => act(() => Promise.resolve());
const toggleEl = () => screen.getByLabelText<HTMLInputElement>(en['procedure.settings.names.label']);

describe('ShowNamesToggle (ADR-0026)', () => {
  it('loading', async () => {
    const { container } = render(<ShowNamesToggle procedureId="proc-1" canEdit api={{ get: () => new Promise(() => {}), set: () => new Promise(() => {}) }} />);
    expect(screen.getByText(en['procedure.settings.names.loading'])).toBeTruthy();
    await expectAccessible(container);
  });

  it('off by default, editable by the owner or an admin', async () => {
    const { api } = controlledApi({ ok: true, showNames: false });
    const { container } = render(<ShowNamesToggle procedureId="proc-1" canEdit api={api} />);
    await flush();
    expect(toggleEl().checked).toBe(false);
    expect(toggleEl().disabled).toBe(false);
    expect(screen.getByText(en['procedure.settings.names.help'])).toBeTruthy();
    expect(screen.getByText(en['procedure.settings.names.currentOff'])).toBeTruthy();
    await expectAccessible(container);
  });

  it('read-only for everyone else', async () => {
    const { api } = controlledApi({ ok: true, showNames: true });
    const { container } = render(<ShowNamesToggle procedureId="proc-1" canEdit={false} api={api} />);
    await flush();
    const toggle = toggleEl();
    expect(toggle.checked).toBe(true);
    expect(toggle.disabled).toBe(true);
    expect(container.textContent).toContain(en['procedure.settings.names.readOnly']);
    expect(container.textContent).toContain(en['procedure.settings.names.currentOn']);
    await expectAccessible(container);
  });

  it('saving, then saved', async () => {
    const { api, calls, pending } = controlledApi({ ok: true, showNames: false });
    const { container } = render(<ShowNamesToggle procedureId="proc-1" canEdit api={api} />);
    await flush();
    fireEvent.click(screen.getByLabelText(en['procedure.settings.names.label']));
    const toggle = toggleEl();
    expect(toggle.checked).toBe(true);
    // Saving keeps the toggle focusable (M4-07): a repeat press is ignored, not disabled away.
    expect(toggle.disabled).toBe(false);
    await expectAccessible(container);
    expect(calls.at(-1)).toEqual({ method: 'set', args: ['proc-1', true] });
    const sets = calls.filter((c) => c.method === 'set').length;
    fireEvent.click(toggle);
    expect(calls.filter((c) => c.method === 'set')).toHaveLength(sets);
    await act(() => {
      pending[0]!.resolve({ ok: true, showNames: true });
      return Promise.resolve();
    });
    expect(screen.getByRole('status').textContent).toContain(en['procedure.settings.names.saved']); // the flag
    expect(screen.getByText(en['procedure.settings.names.currentOn'])).toBeTruthy();
    expect(toggleEl().disabled).toBe(false);
    await expectAccessible(container);
  });

  it('save refused or failed: the setting goes back and says so', async () => {
    const { api, pending } = controlledApi({ ok: true, showNames: false });
    const { container } = render(<ShowNamesToggle procedureId="proc-1" canEdit api={api} />);
    await flush();
    fireEvent.click(screen.getByLabelText(en['procedure.settings.names.label']));
    await act(() => {
      pending[0]!.resolve({ ok: false, error: 'not_found' });
      return Promise.resolve();
    });
    expect(toggleEl().checked).toBe(false);
    expect(screen.getByText(en['procedure.settings.names.saveError'])).toBeTruthy();
    expect(screen.getByText(en['procedure.settings.names.saveErrorBody'])).toBeTruthy();
    await expectAccessible(container);
  });

  it('load error, with a retry', async () => {
    const { api, calls } = controlledApi('reject');
    const { container } = render(<ShowNamesToggle procedureId="proc-1" canEdit api={api} />);
    await flush();
    expect(screen.getByText(en['procedure.settings.names.loadError'])).toBeTruthy();
    await expectAccessible(container);
    fireEvent.click(screen.getByRole('button', { name: en['common.retry'] }));
    await flush();
    expect(calls.filter((c) => c.method === 'get')).toHaveLength(2);
  });
});
