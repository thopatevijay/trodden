// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import axe from 'axe-core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Api, RunStatus } from '../../api';
import en from '../../i18n/en.json';
import refund from './fixtures/draft-get-refund.json';
import trodjr from './fixtures/draft-get-trodjr.json';
import { DraftReview } from './index';
import type { DraftGet, Evidence, EvidenceTarget } from './types';

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const REFUND = refund as DraftGet;
const TRODJR = trodjr as DraftGet;

function evidencePage(n: number, page: number, hidden = 1, deleted = 1): Evidence {
  const pages = Math.ceil(n / 20);
  const onPage = Math.min(20, n - page * 20);
  const listed = Math.max(0, onPage - (page === 0 ? hidden + deleted : 0));
  const items = Array.from({ length: listed }, (_, i) => ({ id: String(100 + page * 20 + i), key: `TRODJR-${String(page * 20 + i + 1)}`, summary: `case ${String(page * 20 + i + 1)}` }));
  return { n, N: n, page, pages, total: n, items, hidden: page === 0 ? hidden : 0, deleted: page === 0 ? deleted : 0, counter: null };
}

function fakeApi(draft: DraftGet | 'reject', status?: RunStatus) {
  const calls = { status: 0, draft: 0, evidence: [] as { target: EvidenceTarget; page: number }[], opened: [] as string[] };
  const api: Api = {
    listWorkTypes: () => new Promise(() => undefined),
    startDiscovery: () => Promise.resolve({ state: 'started', runId: 'run-2', existing: false }),
    status: () => {
      calls.status++;
      if (draft === 'reject') return Promise.reject(new Error('down'));
      return Promise.resolve(status ?? { state: draft.state, step: null, casesN: draft.casesN, errorCode: draft.errorCode });
    },
    draft: () => {
      calls.draft++;
      return draft === 'reject' ? Promise.reject(new Error('down')) : Promise.resolve(draft);
    },
    evidence: (_runId, target, page) => {
      calls.evidence.push({ target, page });
      return Promise.resolve(evidencePage(60, page));
    },
    openIssue: (key) => {
      calls.opened.push(key);
    },
    // M2-08 resolvers: these M2-07 tests run without a procedure (as before approval existed).
    procedure: () => Promise.resolve({ ok: false, error: 'not_found' }),
    preview: () => Promise.resolve({ ok: false, error: 'not_found' }),
    approve: () => Promise.resolve({ ok: false, error: 'not_found' }),
    versions: () => Promise.resolve({ ok: false, error: 'not_found' }),
    searchUsers: () => Promise.resolve({ ok: false, error: 'not_found' }),
    assignOwner: () => Promise.resolve({ ok: false, error: 'not_found' }),
  };
  return { api, calls };
}

function renderReview(api: Api, canStart = true) {
  return render(<DraftReview api={api} runId="run-1" workType="Task" issueTypeId="10002" canStart={canStart} onBack={() => undefined} onRestart={() => undefined} locale="en-US" />);
}

async function expectAccessible(container: HTMLElement): Promise<void> {
  const result = await axe.run(container, { resultTypes: ['violations'], rules: { 'color-contrast': { enabled: false } } });
  const bad = result.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical');
  expect(bad.map((v) => `${v.id}: ${v.help}`)).toEqual([]);
}

/** The refund draft with named teams, as `draft.get` returns them on the sample (ADR-0031: option IDs named at read time). */
function withTeams(p: DraftGet): DraftGet {
  if (p.result?.kind !== 'draft') throw new Error('not a draft');
  const teams: Record<string, string> = { 'status:10001': 'Support', 'status:10002': 'Support', 'status:10003': 'Finance approvals', 'status:10004': 'Finance' };
  return { ...p, result: { ...p.result, steps: p.result.steps.map((st) => ({ ...st, team: teams[st.key] ?? null })) } };
}

describe('branch steps show their team, like spine steps (BL-01, M2-GATE)', () => {
  it('the Finance approval arm shows "Finance approvals team"', async () => {
    const { container } = renderReview(fakeApi(withTeams(REFUND)).api);
    const arm = await screen.findByRole('group', { name: 'When Amount > 500' });
    expect(within(arm).getByText('Finance approvals team')).toBeTruthy();
    expect(screen.getAllByText('Support team').length).toBeGreaterThan(0);
    await expectAccessible(container);
  });

  it('a branch step without a team says "Team not recorded", as a spine step does', async () => {
    renderReview(fakeApi(REFUND).api);
    const arm = await screen.findByRole('group', { name: 'When Amount > 500' });
    expect(within(arm).getByText('Team not recorded')).toBeTruthy();
  });
});

describe('DraftReview states, each with en.json copy', () => {
  it('loading: a skeleton of step rows', () => {
    const api = { ...fakeApi(TRODJR).api, status: () => new Promise<RunStatus>(() => undefined) };
    const { container } = renderReview(api);
    expect(container.querySelectorAll('.skeleton-step')).toHaveLength(5);
    expect(container.querySelector('[aria-busy="true"]')).not.toBeNull();
  });

  it('success: the header, the label source, steps with n of N, the split and the exceptions', async () => {
    const { container } = renderReview(fakeApi(REFUND).api);
    await screen.findByText(en['draft.meta.labelLlm']);
    expect(screen.getByText('Found from 50 resolved cases')).toBeTruthy();
    const list = screen.getByRole('list', { name: en['path.listAria'] });
    const rows = within(list).getAllByRole('listitem');
    expect(rows.map((li) => li.querySelector('.step-label')?.textContent)).toEqual(['Case opened', 'Triage of case', 'Refund issued to customer']);
    expect(rows.map((li) => li.querySelector('.step-jira')?.textContent)).toEqual(['Jira status: Open', 'Jira status: Triage', 'Jira status: Refund issued']);
    expect(screen.getByRole('group', { name: 'When Amount > 500' })).toBeTruthy();
    expect(screen.getByText('Sent back to Triage and redone')).toBeTruthy();
    expect(screen.getByText('Open then Triage then Legal check then Refund issued')).toBeTruthy();
    expect(screen.getByRole('group', { name: 'Otherwise' })).toBeTruthy();
    expect(screen.getAllByText(en['labelSource.llm']).length).toBe(4);
    await expectAccessible(container);
  });

  it('not enough signal: the counts and guidance', async () => {
    const d: DraftGet = { ...TRODJR, state: 'failed', errorCode: 'NOT_ENOUGH_SIGNAL', result: { kind: 'not-enough-signal', cases: 12, activities: 2, needCases: 30, needActivities: 3 } };
    renderReview(fakeApi(d).api);
    expect(await screen.findByRole('heading', { name: en['draft.signal.title'] })).toBeTruthy();
    expect(screen.getByText('12 resolved items, needs 30')).toBeTruthy();
    expect(screen.getByText('2 distinct statuses, needs 3')).toBeTruthy();
    expect(screen.getByText(en['draft.signal.guidance'])).toBeTruthy();
  });

  it('empty: no resolved items, with "Find the procedure" for an owner or admin', async () => {
    const d: DraftGet = { ...TRODJR, state: 'failed', errorCode: 'NOT_ENOUGH_SIGNAL', result: { kind: 'not-enough-signal', cases: 0, activities: 0, needCases: 30, needActivities: 3 } };
    renderReview(fakeApi(d).api);
    expect(await screen.findByRole('heading', { name: en['draft.empty.title'] })).toBeTruthy();
    expect(screen.queryByText(en['status.notEnoughSignal'])).toBeNull();
    expect(screen.getByRole('button', { name: en['home.row.find'] })).toBeTruthy();
  });

  it('failed: the error mapped to copy, with "Try again"', async () => {
    const d: DraftGet = { ...TRODJR, state: 'failed', errorCode: 'JIRA_RATE_LIMITED', result: null };
    const { container } = renderReview(fakeApi(d).api);
    expect(await screen.findByRole('heading', { name: en['draft.run.failedTitle'] })).toBeTruthy();
    expect(screen.getByText(en['draft.run.reason.jira'])).toBeTruthy();
    expect(screen.getByRole('button', { name: en['draft.run.retry'] })).toBeTruthy();
    await expectAccessible(container);
  });

  it('load error: "Couldn\'t load the draft" with "Try again"', async () => {
    renderReview(fakeApi('reject').api);
    expect(await screen.findByRole('heading', { name: en['draft.error.title'] })).toBeTruthy();
    expect(screen.getByRole('button', { name: en['common.retry'] })).toBeTruthy();
  });

  it('LLM fallback: a quiet information note with the reason', async () => {
    renderReview(fakeApi({ ...TRODJR, label: { source: 'deterministic', fallback: 'paused' } }).api);
    expect(await screen.findByRole('heading', { name: en['draft.llm.title'] })).toBeTruthy();
    expect(screen.getByText(en['draft.llm.reason.paused'])).toBeTruthy();
    expect(screen.queryByText(en['labelSource.llm'])).toBeNull();
  });

  it('read-only viewer: the read-only note and no "Find the procedure again"', async () => {
    renderReview(fakeApi(TRODJR).api, false);
    expect(await screen.findByText(en['draft.readOnly'])).toBeTruthy();
    expect(screen.queryByRole('button', { name: en['draft.approved.findAgain'] })).toBeNull();
  });

  it('isSample: the sample badge and note, and no date range', async () => {
    renderReview(fakeApi({ ...TRODJR, isSample: true, range: { from: 0, to: 1 } }).api);
    expect(await screen.findByText(en['common.sampleData'])).toBeTruthy();
    expect(screen.getByText(en['common.sampleData.note'])).toBeTruthy();
    expect(screen.queryByText(/Resolved between/)).toBeNull();
  });
});

describe('untrusted text renders as literal text', () => {
  it('a status name with <script> or a markdown link stays text, never markup or a link', async () => {
    const evil = '<script>window.pwned = 1</script><img src=x onerror="window.pwned=2">';
    const link = '[click me](https://evil.example)';
    const d = JSON.parse(JSON.stringify(REFUND).replaceAll('"Triage"', JSON.stringify(evil)).replaceAll('"Case opened"', JSON.stringify(link))) as DraftGet;
    const { container } = renderReview(fakeApi(d).api);
    await screen.findByText(link);
    expect(screen.getByText(`Jira status: ${evil}`)).toBeTruthy();
    expect(container.querySelector('script, img')).toBeNull();
    expect(container.querySelector('a[href*="evil"]')).toBeNull();
    expect((window as unknown as { pwned?: number }).pwned).toBeUndefined();
  });
});

describe('evidence popover', () => {
  it('opens from "n of N" with Enter, lists visible cases, counts hidden and deleted, pages by 20', async () => {
    const { api, calls } = fakeApi(TRODJR);
    const { container } = renderReview(api);
    const badge = (await screen.findAllByRole('button', { name: /60 of 60 cases\. Show evidence/ }))[0] as HTMLElement;
    badge.focus();
    fireEvent.click(badge);
    const dialog = await screen.findByRole('dialog', { name: '60 of 60 cases took this step' });
    await within(dialog).findByText('TRODJR-1');
    expect(within(dialog).getAllByRole('link')).toHaveLength(18);
    expect(within(dialog).getByText('1 case is not visible to you')).toBeTruthy();
    expect(within(dialog).getByText('1 case was deleted')).toBeTruthy();
    expect(within(dialog).getByText('Page 1 of 3')).toBeTruthy();
    fireEvent.click(within(dialog).getByRole('button', { name: en['evidence.next'] }));
    await within(dialog).findByText('TRODJR-21');
    expect(calls.evidence.map((c) => c.page)).toEqual([0, 1]);
    expect(calls.evidence[0]?.target).toEqual({ stepKey: 'status:10032' });
    fireEvent.click(within(dialog).getByText('TRODJR-21'));
    expect(calls.opened).toEqual(['TRODJR-21']);
    await expectAccessible(container);
  });

  it('traps focus inside, and Esc closes and returns focus to the badge', async () => {
    renderReview(fakeApi(TRODJR).api);
    const badge = (await screen.findAllByRole('button', { name: /Show evidence/ }))[0] as HTMLElement;
    fireEvent.click(badge);
    const dialog = await screen.findByRole('dialog');
    await within(dialog).findByText('TRODJR-1');
    const close = within(dialog).getByRole('button', { name: en['common.close'] });
    // Focus starts on the header (components.md §1); Close, top-right, is the first stop in the Tab order.
    expect(document.activeElement?.tagName).toBe('H2');
    expect(dialog.querySelector('button:not([disabled]), a[href]')).toBe(close);
    const focusables = dialog.querySelectorAll<HTMLElement>('button:not([disabled]), a[href]');
    const last = focusables[focusables.length - 1] as HTMLElement;
    last.focus();
    fireEvent.keyDown(last, { key: 'Tab' });
    expect(document.activeElement).toBe(close);
    fireEvent.keyDown(close, { key: 'Tab', shiftKey: true });
    expect(document.activeElement).toBe(last);
    fireEvent.keyDown(dialog, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(badge);
  });
});

describe('poller', () => {
  it('calls discovery.status every 2 s while active and stops on drafted, then reads the draft once', async () => {
    vi.useFakeTimers();
    const states: RunStatus[] = [
      { state: 'queued', step: null, casesN: null, errorCode: null },
      { state: 'collecting', step: null, casesN: null, errorCode: null },
      { state: 'mining', step: 'collected', casesN: 47, errorCode: null },
      { state: 'drafted', step: 'labelled', casesN: 60, errorCode: null },
    ];
    const { api, calls } = fakeApi(TRODJR);
    const status = vi.fn(() => Promise.resolve(states[Math.min(calls.status++, states.length - 1)] as RunStatus));
    renderReview({ ...api, status });
    await act(() => vi.advanceTimersByTimeAsync(0));
    expect(status).toHaveBeenCalledTimes(1);
    expect(screen.getByText(en['run.stage.queued'])).toBeTruthy();
    await act(() => vi.advanceTimersByTimeAsync(1_999));
    expect(status).toHaveBeenCalledTimes(1);
    await act(() => vi.advanceTimersByTimeAsync(1));
    expect(status).toHaveBeenCalledTimes(2);
    await act(() => vi.advanceTimersByTimeAsync(2_000));
    expect(status).toHaveBeenCalledTimes(3);
    expect(screen.getByText('Read 47 resolved items')).toBeTruthy();
    await act(() => vi.advanceTimersByTimeAsync(2_000));
    expect(status).toHaveBeenCalledTimes(4);
    expect(calls.draft).toBe(1);
    await act(() => vi.advanceTimersByTimeAsync(20_000));
    expect(status).toHaveBeenCalledTimes(4);
    expect(calls.draft).toBe(1);
  });

  it.each([
    ['failed', 'JIRA_ERROR'],
    ['failed', 'NOT_ENOUGH_SIGNAL'],
  ] as const)('stops on %s (%s)', async (state, errorCode) => {
    vi.useFakeTimers();
    const d: DraftGet = { ...TRODJR, state, errorCode, result: errorCode === 'NOT_ENOUGH_SIGNAL' ? { kind: 'not-enough-signal', cases: 12, activities: 2, needCases: 30, needActivities: 3 } : null };
    const { api } = fakeApi(d);
    const status = vi.fn(() => Promise.resolve({ state, step: null, casesN: 12, errorCode } as RunStatus));
    renderReview({ ...api, status });
    await act(() => vi.advanceTimersByTimeAsync(10_000));
    expect(status).toHaveBeenCalledTimes(1);
  });
});

