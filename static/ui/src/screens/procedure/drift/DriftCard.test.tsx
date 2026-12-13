// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import axe from 'axe-core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { t } from '../../../i18n/t';
import { DriftCard } from './DriftCard';
import type { Decision, DriftApi, DriftListView } from './driftApi';
import { WorkflowBanner } from './WorkflowBanner';

afterEach(cleanup);

async function expectAccessible(container: HTMLElement): Promise<void> {
  const result = await axe.run(container, { resultTypes: ['violations'] });
  expect(result.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => `${v.id}: ${v.help}`)).toEqual([]);
}

const never = <T,>() => new Promise<T>(() => undefined);
const flush = () => act(() => Promise.resolve());
const KEYS = ['TROD-61', 'TROD-62', 'TROD-63', 'TROD-64', 'TROD-65', 'TROD-66'];

/** The M3-05 shape: Legal check skipped in 6 of the last 10 cases since v1. */
export const LEGAL_ALERT: DriftListView = {
  ok: true,
  procedureId: 'proc-1',
  versionN: 1,
  threshold: { k: 3, n: 10 },
  alerts: [
    {
      id: 'alert-1',
      deviationKey: 'skipped:status:10404',
      kind: 'skipped',
      label: 'Legal check',
      statusId: '10404',
      k: 6,
      windowN: 10,
      deviated: KEYS.map((key, i) => ({ id: String(70061 + i), key })),
      followed: ['TROD-67', 'TROD-68', 'TROD-69', null].map((key, i) => ({ id: String(70067 + i), key })),
      hidden: 1,
    },
  ],
  rate: { conforming: 4, checked: 10, workflowChanged: 0, rate: 0.4 },
  workflowChange: null,
  canDecide: true,
};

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
    expect(container.querySelectorAll('.skeleton')).toHaveLength(2);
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
    expect(screen.getByText('8 of 10 cases followed v1 since it was approved.')).toBeTruthy();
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

  it('workflow changed: the banner names the new status, and is never shown as an alert', async () => {
    const { container } = await show({ ...LEGAL_ALERT, alerts: [], workflowChange: { statuses: [{ id: '10500', name: 'Fraud review' }, { id: '10501', name: null }], firstSeenAt: 1, checks: 2 } });
    expect(screen.getByRole('heading', { name: t('drift.workflow.title', { version: 1 }) })).toBeTruthy();
    expect(screen.getByText('New status: Fraud review')).toBeTruthy();
    expect(screen.getByText('New status: Status 10501')).toBeTruthy();
    expect(screen.getByText(t('drift.empty.title'))).toBeTruthy();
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
    fireEvent.click(screen.getAllByRole('button', { name: 'Reconfirm v1' })[0] as HTMLElement);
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
    fireEvent.click(screen.getAllByRole('button', { name: 'Mark as exception' })[0] as HTMLElement);
    await flush();
    expect(calls).toContain('exception:proc-1:alert-1:Waived by legal for Q4');
  });

  it('revise: opens the new run through onRevised', async () => {
    const { onRevised, calls } = await show(LEGAL_ALERT);
    fireEvent.click(screen.getByRole('button', { name: 'Revise to v2' }));
    expect(screen.getByRole('alertdialog').textContent).toContain('Agents keep getting v1 until you do.');
    fireEvent.click(screen.getAllByRole('button', { name: 'Revise to v2' })[0] as HTMLElement);
    await flush();
    expect(calls).toContain('revise:proc-1:alert-1');
    expect(onRevised).toHaveBeenCalledWith('run-2');
  });

  it('conflict and failure keep the alert open with a message inside the dialog', async () => {
    const { container } = await show(LEGAL_ALERT, { reconfirm: () => Promise.resolve({ ok: false, error: 'CONFLICT' } as const) });
    fireEvent.click(screen.getByRole('button', { name: 'Reconfirm v1' }));
    fireEvent.click(screen.getAllByRole('button', { name: 'Reconfirm v1' })[0] as HTMLElement);
    await flush();
    expect(screen.getByRole('alertdialog').textContent).toContain(t('drift.decide.conflict'));
    await expectAccessible(container);
    cleanup();
    await show(LEGAL_ALERT, { reconfirm: () => Promise.reject(new Error('down')) });
    fireEvent.click(screen.getByRole('button', { name: 'Reconfirm v1' }));
    fireEvent.click(screen.getAllByRole('button', { name: 'Reconfirm v1' })[0] as HTMLElement);
    await flush();
    expect(screen.getByRole('alertdialog').textContent).toContain(t('drift.decide.error'));
  });
});

describe('WorkflowBanner', () => {
  it('is a status message, not an alert', async () => {
    const { container } = render(<WorkflowBanner change={{ statuses: [{ id: '1', name: 'Fraud review' }], firstSeenAt: 0, checks: 1 }} version={2} />);
    expect(screen.getByRole('status').textContent).toContain(t('drift.workflow.title', { version: 2 }));
    await expectAccessible(container);
  });
});
