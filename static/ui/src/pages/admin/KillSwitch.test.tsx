// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import axe from 'axe-core';
import { afterEach, describe, expect, it } from 'vitest';
import { t } from '../../i18n/t';
import { KillSwitchSection, type KillSwitchApi, type KillSwitchResponse } from './KillSwitch';

afterEach(cleanup);

const ready = (killSwitch: boolean): KillSwitchResponse => ({ ok: true, killSwitch, cap: 400_000, used: 51_605 });

function apiFor(initial: KillSwitchResponse | Error, onSet: (on: boolean) => Promise<KillSwitchResponse> = (on) => Promise.resolve(ready(on))) {
  const sets: boolean[] = [];
  const api: KillSwitchApi = {
    get: () => (initial instanceof Error ? Promise.reject(initial) : Promise.resolve(initial)),
    set: (on) => (sets.push(on), onSet(on)),
  };
  return { api, sets };
}

const flush = () => act(() => Promise.resolve());
const toggle = () => screen.getByLabelText(t('admin.kill.label'));

describe('KillSwitchSection', () => {
  it('asks before pausing, then saves and shows the paused status', async () => {
    const { api, sets } = apiFor(ready(false));
    render(<KillSwitchSection api={api} />);
    await flush();
    expect(screen.getByText(t('admin.kill.help'))).toBeTruthy();
    fireEvent.click(toggle());
    expect(sets).toEqual([]);
    expect(screen.getByRole('alertdialog')).toBeTruthy();
    expect(document.activeElement?.textContent).toBe(t('admin.kill.confirm.title'));
    fireEvent.click(screen.getByText(t('admin.kill.confirm.action')));
    await flush();
    expect(sets).toEqual([true]);
    expect(screen.getByText(t('status.killSwitchOn'))).toBeTruthy();
    expect(screen.getByText(t('admin.kill.onBody'))).toBeTruthy();
    expect(screen.getByText(t('admin.settings.saved'))).toBeTruthy();
  });

  it('cancel leaves it off and returns focus to the toggle', async () => {
    const { api, sets } = apiFor(ready(false));
    render(<KillSwitchSection api={api} />);
    await flush();
    fireEvent.click(toggle());
    fireEvent.click(screen.getByText(t('common.cancel')));
    expect(sets).toEqual([]);
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(document.activeElement).toBe(toggle());
  });

  it('Esc cancels the confirm', async () => {
    const { api, sets } = apiFor(ready(false));
    render(<KillSwitchSection api={api} />);
    await flush();
    fireEvent.click(toggle());
    fireEvent.keyDown(screen.getByRole('alertdialog'), { key: 'Escape' });
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(sets).toEqual([]);
    expect(document.activeElement).toBe(toggle());
  });

  it('turning it off does not ask', async () => {
    const { api, sets } = apiFor(ready(true));
    render(<KillSwitchSection api={api} />);
    await flush();
    fireEvent.click(toggle());
    await flush();
    expect(sets).toEqual([false]);
    expect(screen.queryByRole('alertdialog')).toBeNull();
  });

  it('shows a save error and keeps the old value', async () => {
    const { api } = apiFor(ready(true), () => Promise.reject(new Error('net')));
    render(<KillSwitchSection api={api} />);
    await flush();
    fireEvent.click(toggle());
    await flush();
    expect(screen.getByText(t('admin.kill.saveErrorOff'))).toBeTruthy();
    expect(screen.getByText(t('common.retry'))).toBeTruthy();
    expect((toggle() as HTMLInputElement).checked).toBe(true);
  });

  it('load error offers a retry; a 403 renders nothing', async () => {
    const failed = render(<KillSwitchSection api={apiFor(new Error('x')).api} />);
    await flush();
    expect(screen.getByText(t('admin.kill.loadError'))).toBeTruthy();
    failed.unmount();
    const { container } = render(<KillSwitchSection api={apiFor({ ok: false, error: 'forbidden', status: 403 }).api} />);
    await flush();
    expect(container.innerHTML).toBe('');
  });

  it('has no axe violations, off and confirming', async () => {
    const { api } = apiFor(ready(false));
    const { container } = render(<KillSwitchSection api={api} />);
    await flush();
    expect((await axe.run(container)).violations).toEqual([]);
    fireEvent.click(toggle());
    expect((await axe.run(container)).violations).toEqual([]);
  });
});
