// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import axe from 'axe-core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Api, ListWorkTypes, WorkTypeRow } from '../api';
import { t } from '../i18n/t';
import type { BadgeView } from '../screens/procedure/drift/driftApi';
import { POLL_MS, ProjectPage } from './ProjectPage';

afterEach(cleanup);

const never = <T,>() => new Promise<T>(() => undefined);
const NO_DRIFT: BadgeView = { ok: true, projectId: '10300', total: 0, procedures: [] };

function api(rows: WorkTypeRow[], opened: string[] = []): Api {
  const list: ListWorkTypes = { state: 'ready', canStart: true, workTypes: rows };
  return {
    listWorkTypes: () => Promise.resolve(list),
    driftBadge: () => Promise.resolve(NO_DRIFT),
    startDiscovery: never,
    status: (runId) => (opened.push(runId), never()),
    draft: (runId) => (opened.push(runId), never()),
    evidence: never,
    openIssue: () => undefined,
    // The run page reads procedure.get first (M4-09: an approved run renders its stored version).
    procedure: (runId) => (opened.push(runId), never()),
    preview: never,
    approve: never,
    versions: never,
    searchUsers: never,
    assignOwner: never,
  };
}

const settle = async () => {
  await act(() => Promise.resolve());
  await act(() => Promise.resolve());
};
const rowOf = (name: string): HTMLElement => screen.getByText(name).closest('li') as HTMLElement;

describe('project home: run progress is announced (M3-09)', () => {
  it('a run the page was polling finishes: "Draft ready for …" in the polite live region', async () => {
    vi.useFakeTimers();
    const answers: ListWorkTypes[] = [
      { state: 'ready', canStart: true, workTypes: [{ id: '10206', name: 'Refund over policy limit', run: { runId: 'run-1', state: 'mining' }, current: null }] },
      { state: 'ready', canStart: true, workTypes: [{ id: '10206', name: 'Refund over policy limit', run: { runId: 'run-1', state: 'drafted' }, current: null }] },
    ];
    const live = () => document.querySelector('[aria-live="polite"]')?.textContent;
    render(<ProjectPage api={{ ...api([]), listWorkTypes: () => Promise.resolve(answers.shift() ?? answers[0]!) }} />);
    await settle();
    expect(live()).toBe('');
    await act(async () => void (await vi.advanceTimersByTimeAsync(POLL_MS)));
    await settle();
    expect(live()).toBe(t('home.live.drafted', { workType: 'Refund over policy limit' }));
    vi.useRealTimers();
  });
});

describe('project home: an approved procedure (BL-01, M2-GATE: it showed "Draft · Review draft")', () => {
  it('shows "Approved v1" and "Open", which opens the approved run', async () => {
    const opened: string[] = [];
    const { container } = render(<ProjectPage api={api([{ id: '10206', name: 'Refund over policy limit', run: { runId: 'run-1', state: 'drafted' }, current: { n: 1, runId: 'run-1' } }], opened)} />);
    await settle();
    const row = rowOf('Refund over policy limit');
    expect(within(row).getByText(t('status.approved', { version: 1 }))).toBeTruthy();
    expect(within(row).queryByText(t('status.draft'))).toBeNull();
    expect(within(row).queryByRole('button', { name: t('home.row.review') })).toBeNull();
    fireEvent.click(within(row).getByRole('button', { name: t('home.row.open') }));
    await settle();
    expect(opened.length).toBeGreaterThan(0);
    expect(new Set(opened)).toEqual(new Set(['run-1']));
    const result = await axe.run(container, { resultTypes: ['violations'] });
    expect(result.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical')).toEqual([]);
  });

  it('a newer draft after an approval: "Approved v1" with "Review draft" for the new run; a re-run in progress: "View progress"', async () => {
    render(<ProjectPage api={api([
      { id: '10206', name: 'Refund over policy limit', run: { runId: 'run-2', state: 'drafted' }, current: { n: 1, runId: 'run-1' } },
      { id: '10207', name: 'Chargeback', run: { runId: 'run-3', state: 'mining' }, current: { n: 2, runId: 'run-0' } },
    ])} />);
    await settle();
    const refund = rowOf('Refund over policy limit');
    expect(within(refund).getByText(t('status.approved', { version: 1 }))).toBeTruthy();
    expect(within(refund).getByRole('button', { name: t('home.row.review') })).toBeTruthy();
    const chargeback = rowOf('Chargeback');
    expect(within(chargeback).getByText(t('status.approved', { version: 2 }))).toBeTruthy();
    expect(within(chargeback).getByRole('button', { name: t('home.row.viewProgress') })).toBeTruthy();
  });

  it('a current version whose row links no run still shows "Approved v1"; Open opens the latest run (BL-01 7700893272)', async () => {
    const opened: string[] = [];
    render(<ProjectPage api={api([{ id: '10206', name: 'Refund over policy limit', run: { runId: 'run-1', state: 'drafted' }, current: { n: 1, runId: null } }], opened)} />);
    await settle();
    const row = rowOf('Refund over policy limit');
    expect(within(row).getByText(t('status.approved', { version: 1 }))).toBeTruthy();
    expect(within(row).queryByText(t('status.draft'))).toBeNull();
    fireEvent.click(within(row).getByRole('button', { name: t('home.row.open') }));
    await settle();
    expect(new Set(opened)).toEqual(new Set(['run-1']));
  });

  it('a draft with no approval still shows "Draft · Review draft"', async () => {
    render(<ProjectPage api={api([{ id: '10206', name: 'Refund over policy limit', run: { runId: 'run-1', state: 'drafted' }, current: null }])} />);
    await settle();
    const row = rowOf('Refund over policy limit');
    expect(within(row).getByText(t('status.draft'))).toBeTruthy();
    expect(within(row).getByRole('button', { name: t('home.row.review') })).toBeTruthy();
  });
});

describe('project home: headings (owner decision 2026-12-15)', () => {
  it('the h1 is "Procedures" and the first group heading differs from it', async () => {
    render(<ProjectPage api={api([{ id: '10206', name: 'Refund over policy limit', run: { runId: 'run-1', state: 'drafted' }, current: { n: 1, runId: 'run-1' } }])} />);
    await settle();
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Procedures');
    const groups = screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent);
    expect(groups[0]).toBe('Work types in this project');
    expect(groups).not.toContain('Procedures');
    expect(screen.getByText(/agents are served the approved version\./)).toBeTruthy();
  });
});

describe('project home: first load after a cold start (BL-01 7762689164)', () => {
  const row: WorkTypeRow = { id: '10206', name: 'Refund over policy limit', run: { runId: 'run-1', state: 'drafted' }, current: null };
  const list: ListWorkTypes = { state: 'ready', canStart: true, workTypes: [row] };

  it('a failed first load is retried once automatically and shows the list, not the error', async () => {
    const listWorkTypes = vi.fn<Api['listWorkTypes']>().mockRejectedValueOnce(new Error('cold start')).mockResolvedValue(list);
    render(<ProjectPage api={{ ...api([]), listWorkTypes }} />);
    await settle();
    await settle();
    expect(listWorkTypes).toHaveBeenCalledTimes(2);
    expect(screen.getByText('Refund over policy limit')).toBeTruthy();
    expect(screen.queryByText(t('home.error.title'))).toBeNull();
  });

  it('a second failure shows the error with Try again, after exactly one automatic retry', async () => {
    const listWorkTypes = vi.fn<Api['listWorkTypes']>().mockRejectedValue(new Error('down'));
    render(<ProjectPage api={{ ...api([]), listWorkTypes }} />);
    await settle();
    await settle();
    expect(listWorkTypes).toHaveBeenCalledTimes(2);
    expect(screen.getByText(t('home.error.title'))).toBeTruthy();
  });
});

describe('project home: a run refused for not enough signal (M4-GATE #51, v1.0.1)', () => {
  it('shows the neutral "Not enough signal" badge, not "Run failed"; any other failure still says "Run failed"', async () => {
    const { container } = render(
      <ProjectPage
        api={api([
          { id: '10002', name: 'Task', run: { runId: 'run-1', state: 'failed', errorCode: 'NOT_ENOUGH_SIGNAL', signal: { cases: 12, activities: 2 } }, current: null },
          { id: '10004', name: 'Story', run: { runId: 'run-3', state: 'failed', errorCode: 'NOT_ENOUGH_SIGNAL', signal: { cases: 0, activities: 0 } }, current: null },
          { id: '10003', name: 'Bug', run: { runId: 'run-2', state: 'failed', errorCode: 'JIRA_RATE_LIMITED' }, current: null },
        ])}
      />,
    );
    await settle();
    const task = rowOf('Task');
    expect(within(task).getByText(t('status.notEnoughSignal'))).toBeTruthy();
    expect(within(task).queryByText(t('status.runFailed'))).toBeNull();
    expect(within(task).getByText(t('status.notEnoughSignal')).closest('.badge')?.className).toContain('badge-neutral');
    // home.md "Not enough signal": the failed threshold as meta text, and the reason replaces "Find the procedure".
    expect(within(task).getByText(t('home.signal.items', { count: 12 }))).toBeTruthy();
    expect(within(task).getByText(t('home.signal.activities', { count: 2 }))).toBeTruthy();
    expect(within(task).queryByRole('button')).toBeNull();
    const story = rowOf('Story');
    expect(within(story).getByText(t('home.signal.items', { count: 0 }))).toBeTruthy();
    expect(within(story).queryByText(t('home.signal.activities', { count: 0 }))).toBeNull();
    expect(within(story).queryByRole('button')).toBeNull();
    // A real failure keeps its badge and still offers a new run.
    expect(within(rowOf('Bug')).getByText(t('status.runFailed'))).toBeTruthy();
    expect(within(rowOf('Bug')).getByRole('button', { name: t('home.row.findAria', { workType: 'Bug' }) })).toBeTruthy();
    const violations = (await axe.run(container)).violations.filter((v) => v.impact === 'serious' || v.impact === 'critical');
    expect(violations).toEqual([]);
  });
});
