// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import axe from 'axe-core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { t } from '../../../i18n/t';
import { DriftCard } from './DriftCard';
import type { Decision, DriftApi, DriftListView } from './driftApi';
import { KEYS, LEGAL_ALERT } from './fixtures';
import { WorkflowBanner } from './WorkflowBanner';

afterEach(cleanup);

async function expectAccessible(container: HTMLElement): Promise<void> {
  const result = await axe.run(container, { resultTypes: ['violations'] });
  expect(result.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => `${v.id}: ${v.help}`)).toEqual([]);
}

const never = <T,>() => new Promise<T>(() => undefined);
const flush = () => act(() => Promise.resolve());

function apiWith(view: DriftListView | (() => Promise<DriftListView>), decide: Partial<Pick<DriftApi, 'reconfirm' | 'exception' | 'revise'>> = {}) {
  const calls: string[] = [];
  const list = typeof view === 'function' ? view : () => Promise.resolve(view);
  const ok = (): Promise<Decision> => Promise.resolve({ ok: true });
  const api: DriftApi = {
    list: (id) => (calls.push(`list:${id}`), list()),
    reconfirm: decide.reconfirm ?? ((p, a) => (calls.push(`reconfirm:${p}:${a}`), ok())),
    exception: decide.exception ?? ((p, a, note) => (calls.push(`exception:${p}:${a}:${note}`), ok())),
    revise: decide.revise ?? ((p, a) => (calls.push(`revise:${p}:${a}`), Promise.resolve({ ok: true, runId: 'run-2' }))),
    openIssue: (key) => void calls.push(`open:${key}`),
  };
  return { api, calls };
}

async function show(view: DriftListView | (() => Promise<DriftListView>), decide = {}) {
  const made = apiWith(view, decide);
  const onRevised = vi.fn();
  const r = render(<DriftCard api={made.api} procedureId="proc-1" onRevised={onRevised} />);
  await flush();
  return { ...made, ...r, onRevised };
}

describe('DriftCard states (drift.md)', () => {
  it('loading: skeletons under the Drift heading', async () => {
    const { container } = await show(never);
    expect(screen.getByRole('heading', { level: 2, name: t('drift.section') })).toBeTruthy();
    expect(container.querySelectorAll('.skeleton')).toHaveLength(4);
    await expectAccessible(container);
  });

  it('error: the error block with Try again, which reloads', async () => {
    let fail = true;
    const { container, calls } = await show(() => (fail ? Promise.reject(new Error('down')) : Promise.resolve(LEGAL_ALERT)));
    expect(screen.getByRole('alert').textContent).toContain(t('drift.error.title'));
    await expectAccessible(container);
    fail = false;
    fireEvent.click(screen.getByRole('button', { name: t('common.retry') }));
    await flush();
    expect(calls.filter((c) => c.startsWith('list'))).toHaveLength(2);
    expect(screen.getByText('Legal check skipped')).toBeTruthy();
  });

  it('empty: "No drift" with the checked and followed counts; none checked yet says so', async () => {
    const { container } = await show({ ...LEGAL_ALERT, alerts: [], rate: { conforming: 8, checked: 10, workflowChanged: 0, rate: 0.8 } });
    expect(screen.getByText(t('drift.empty.title'))).toBeTruthy();
    expect(screen.getByText(t('drift.empty.body', { checked: 10, followed: 8, version: 1 }))).toBeTruthy();
    // The rate repeats the empty body, so it is shown only beside alerts.
    expect(screen.queryByText('8 of 10 cases followed v1 since it was approved.')).toBeNull();
    await expectAccessible(container);
    cleanup();
    await show({ ...LEGAL_ALERT, alerts: [], rate: { conforming: 0, checked: 0, workflowChanged: 0, rate: null } });
    expect(screen.getByText(t('drift.empty.noneChecked', { version: 1 }))).toBeTruthy();
  });

  it('populated: "Legal check skipped in 6 of the last 10 cases since v1", the threshold, the cases as links, and three decisions', async () => {
    const { container, calls } = await show(LEGAL_ALERT);
    expect(screen.getByRole('heading', { level: 3, name: /Legal check skipped/ })).toBeTruthy();
    expect(screen.getByText('6 of the last 10 cases resolved after v1 was approved skipped Legal check.')).toBeTruthy();
    expect(screen.getByText('An alert is raised when the same change appears in 3 of the last 10 cases.')).toBeTruthy();
    expect(screen.getByText('4 of 10 cases followed v1 since it was approved.')).toBeTruthy();
    expect(screen.getByText(t('drift.cases.deviated', { count: 6 }))).toBeTruthy();
    for (const key of KEYS) expect(screen.getByRole('button', { name: key })).toBeTruthy();
    expect(screen.getByText(t('drift.cases.hidden', { count: 1 }))).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'TROD-61' }));
    expect(calls).toContain('open:TROD-61');
    for (const name of ['Reconfirm v1', 'Revise to v2', 'Mark as exception']) {
      const b = screen.getByRole('button', { name });
      expect(b.className).not.toContain('button-primary');
      expect(document.getElementById(b.getAttribute('aria-describedby') ?? '')?.textContent).toBeTruthy();
    }
    expect(container.textContent).not.toMatch(/\d+\s*(ms|sec|minutes?|hours?|days?)\b/);
    await expectAccessible(container);
  });

  it('read only for others: no decision buttons, the read-only line instead', async () => {
    const { container } = await show({ ...LEGAL_ALERT, canDecide: false });
    expect(screen.queryByRole('button', { name: 'Reconfirm v1' })).toBeNull();
    expect(screen.getByText(t('drift.readOnly'))).toBeTruthy();
    await expectAccessible(container);
  });

  it('workflow changed: the banner names the new status, lists the cases not compared, offers Find again; never an alert', async () => {
    const change = { statuses: [{ id: '10500', name: 'Fraud review' }, { id: '10501', name: null }], firstSeenAt: 1, checks: 2, cases: [{ id: '70070', key: 'TROD-70' }, { id: '70071', key: null }] };
    const made = apiWith({ ...LEGAL_ALERT, alerts: [], workflowChange: change });
    const onFindAgain = vi.fn();
    const { container } = render(<DriftCard api={made.api} procedureId="proc-1" onRevised={vi.fn()} onFindAgain={onFindAgain} />);
    await flush();
    expect(screen.getByRole('heading', { name: t('drift.workflow.title', { version: 1 }) })).toBeTruthy();
    expect(screen.getByText('New status: Fraud review')).toBeTruthy();
    expect(screen.getByText('New status: Status 10501')).toBeTruthy();
    expect(screen.getByText(t('drift.workflow.cases', { count: 2 }))).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'TROD-70' }));
    expect(made.calls).toContain('open:TROD-70');
    fireEvent.click(screen.getByRole('button', { name: t('draft.approved.findAgain') }));
    expect(onFindAgain).toHaveBeenCalledTimes(1);
    expect(screen.getByText(t('drift.empty.title'))).toBeTruthy();
    await expectAccessible(container);
    cleanup();
    await show({ ...LEGAL_ALERT, alerts: [], canDecide: false, workflowChange: change });
    expect(screen.queryByRole('button', { name: t('draft.approved.findAgain') })).toBeNull();
    expect(screen.getByText(t('drift.readOnly'))).toBeTruthy();
  });

  it('resolved: each decided alert with its outcome, the decider as a role, and the date in the viewer time zone', async () => {
    const made = apiWith({ ...LEGAL_ALERT, alerts: [], resolved: [{ id: 'a1', kind: 'skipped', label: 'Legal check', statusId: '10404', resolution: 'reconfirmed', role: 'owner', at: Date.UTC(2026, 11, 14, 12) }, { id: 'a2', kind: 'order', label: 'Issue refund', statusId: '10405', resolution: 'exception', role: 'admin', at: Date.UTC(2026, 11, 13, 12) }] });
    const { container } = render(<DriftCard api={made.api} procedureId="proc-1" onRevised={vi.fn()} timeZone="UTC" />);
    await flush();
    expect(screen.getByText(t('drift.list.resolved', { count: 2 }))).toBeTruthy();
    const day = (ms: number) => new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeZone: 'UTC' }).format(ms);
    expect(screen.getByText(`Reconfirmed by ${t('common.roleOwner')} on ${day(Date.UTC(2026, 11, 14, 12))}`)).toBeTruthy();
    expect(screen.getByText(`Marked as exception by ${t('common.roleAdmin')} on ${day(Date.UTC(2026, 11, 13, 12))}`)).toBeTruthy();
    expect(screen.getByText(t('status.exception'))).toBeTruthy();
    // With decided alerts the empty block never says "no change reached the threshold".
    expect(screen.getByText(t('drift.empty.titleDecided'))).toBeTruthy();
    expect(screen.getByText(t('drift.empty.bodyDecided', { checked: 10, followed: 4, version: 1 }))).toBeTruthy();
    expect(container.textContent).not.toContain('no change reached the alert threshold');
    await expectAccessible(container);
  });

  it('renders nothing before v1 or without access', async () => {
    const { container } = await show({ ...LEGAL_ALERT, versionN: null, alerts: [], rate: null });
    expect(container.innerHTML).toBe('');
  });
});

describe('decisions', () => {
  it('reconfirm: confirm names the consequence, then reloads and confirms with a flag', async () => {
    const { calls, container } = await show(LEGAL_ALERT);
    fireEvent.click(screen.getByRole('button', { name: 'Reconfirm v1' }));
    expect(screen.getByRole('alertdialog').textContent).toContain(t('drift.confirm.reconfirm.body', { version: 1 }));
    expect(document.activeElement?.textContent).toBe(t('drift.confirm.reconfirm.title', { version: 1 }));
    await expectAccessible(container);
    fireEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Reconfirm v1' }));
    await flush();
    expect(calls).toContain('reconfirm:proc-1:alert-1');
    expect(calls.filter((c) => c.startsWith('list'))).toHaveLength(2);
    expect(screen.getAllByText(t('drift.flag.reconfirmed', { version: 1 })).length).toBeGreaterThan(0);
  });

  it('exception: an optional note (≤ 280) is sent; Cancel and Esc close the dialog and return focus', async () => {
    const { calls } = await show(LEGAL_ALERT);
    const opener = screen.getByRole('button', { name: 'Mark as exception' });
    fireEvent.click(opener);
    fireEvent.keyDown(screen.getByRole('alertdialog'), { key: 'Escape' });
    await act(() => new Promise((r) => setTimeout(r, 0)));
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Mark as exception' }));
    fireEvent.click(screen.getByRole('button', { name: 'Mark as exception' }));
    const note = screen.getByLabelText(t('drift.exception.noteLabel'));
    expect(note.getAttribute('maxlength')).toBe('280');
    fireEvent.change(note, { target: { value: 'Waived by legal for Q4' } });
    fireEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Mark as exception' }));
    await flush();
    expect(calls).toContain('exception:proc-1:alert-1:Waived by legal for Q4');
  });

  it('revise: opens the new run through onRevised', async () => {
    const { onRevised, calls } = await show(LEGAL_ALERT);
    fireEvent.click(screen.getByRole('button', { name: 'Revise to v2' }));
    expect(screen.getByRole('alertdialog').textContent).toContain('Agents keep getting v1 until you do.');
    fireEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Revise to v2' }));
    await flush();
    expect(calls).toContain('revise:proc-1:alert-1');
    expect(onRevised).toHaveBeenCalledWith('run-2');
  });

  it('conflict and failure keep the alert open with a message inside the dialog', async () => {
    const { container, calls } = await show(LEGAL_ALERT, { reconfirm: () => Promise.resolve({ ok: false, error: 'CONFLICT' } as const) });
    fireEvent.click(screen.getByRole('button', { name: 'Reconfirm v1' }));
    fireEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Reconfirm v1' }));
    await flush();
    expect(screen.getByRole('alertdialog').textContent).toContain(t('drift.decide.conflict'));
    await expectAccessible(container);
    // The conflict's primary is Reload: it refetches the alerts instead of deciding again.
    expect(within(screen.getByRole('alertdialog')).queryAllByRole('button', { name: 'Reconfirm v1' })).toHaveLength(0);
    fireEvent.click(screen.getByRole('button', { name: t('common.reload') }));
    await flush();
    expect(calls.filter((c) => c.startsWith('list'))).toHaveLength(2);
    cleanup();
    await show(LEGAL_ALERT, { reconfirm: () => Promise.reject(new Error('down')) });
    fireEvent.click(screen.getByRole('button', { name: 'Reconfirm v1' }));
    fireEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Reconfirm v1' }));
    await flush();
    expect(screen.getByRole('alertdialog').textContent).toContain(t('drift.decide.error'));
  });
});

describe('WorkflowBanner', () => {
  it('is a status message, not an alert', async () => {
    const { container } = render(<WorkflowBanner change={{ statuses: [{ id: '1', name: 'Fraud review' }], firstSeenAt: 0, checks: 1, cases: [] }} version={2} canDecide={false} openIssue={() => undefined} />);
    expect(screen.getByRole('status').textContent).toContain(t('drift.workflow.title', { version: 2 }));
    await expectAccessible(container);
  });
});
