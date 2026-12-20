// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import axe from 'axe-core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Api } from '../../api';
import en from '../../i18n/en.json';
import refund from './fixtures/draft-get-refund.json';
import { DraftReview } from './index';
import { OwnerPicker, SEARCH_DEBOUNCE_MS } from './OwnerPicker';
import type { ApproveOutcome, ApprovePreview, ProcedureView, ReviewEdits, VersionsView } from './procedureTypes';
import { cleanWording } from './StepEditor';
import type { DraftGet } from './types';
import { VersionHistory } from './VersionHistory';

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const REFUND = refund as DraftGet;
const NF = { ok: false, error: 'not_found' } as const;

function proc(role: 'owner' | 'admin' | 'user', baseN = 0): ProcedureView {
  return { procedureId: 'proc-1', baseN, current: baseN === 0 ? null : baseN, currentRunId: null, currentApproval: baseN === 0 ? null : { approver: { kind: 'role', role: 'admin' }, fromCases: 50 }, retired: false, owner: role === 'owner' ? { kind: 'you' } : { kind: 'role', role: 'owner' }, viewer: { canApprove: role !== 'user', canAssign: role === 'admin', role } };
}

const PREVIEW: ApprovePreview = { ok: true, next: 1, baseN: 0, N: 50, counts: { steps: 4, splits: 1, exceptions: 1, rejected: 0 }, wording: { llm: 3, owner: 1, jira: 0 }, changes: [], steps: [{ key: 'status:10001', label: 'Case opened', number: 1, n: 50, N: 50 }] };
const VERSIONS: VersionsView = {
  versions: [
    { n: 2, approvedAt: Date.UTC(2026, 11, 12, 15, 4), fromCases: 56, approver: { kind: 'role', role: 'owner' }, current: true },
    { n: 1, approvedAt: Date.UTC(2026, 11, 11, 9, 0), fromCases: 50, approver: { kind: 'role', role: 'admin' }, current: false },
  ],
  diff: { from: 1, to: 2, rows: [{ kind: 'reworded', key: 'status:10002', step: 'Triage', before: { position: 2, label: 'Triage of case', team: null, n: 50, N: 50, rule: null }, after: { position: 2, label: 'Check refund policy', team: null, n: 50, N: 50, rule: null } }] },
};

function fakeApi(over: Partial<Api> = {}) {
  const calls = { approve: [] as { baseN: number; edits: ReviewEdits }[], preview: [] as ReviewEdits[], assign: [] as string[] };
  const api: Api = {
    listWorkTypes: () => new Promise(() => undefined),
    startDiscovery: () => Promise.resolve({ state: 'started', runId: 'run-2', existing: false }),
    status: () => Promise.resolve({ state: 'drafted', step: null, casesN: 50, errorCode: null }),
    draft: () => Promise.resolve(REFUND),
    evidence: () => new Promise(() => undefined),
    openIssue: () => undefined,
    procedure: () => Promise.resolve(proc('owner')),
    preview: (_r, edits) => {
      calls.preview.push(edits);
      return Promise.resolve(PREVIEW);
    },
    approve: (_r, baseN, edits): Promise<ApproveOutcome> => {
      calls.approve.push({ baseN, edits });
      return Promise.resolve({ ok: true, n: baseN + 1 });
    },
    versions: () => Promise.resolve(VERSIONS),
    searchUsers: (q) => Promise.resolve({ ok: true, users: [{ accountId: 'acc-10', displayName: 'Finance ops lead' }, { accountId: 'acc-11', displayName: 'Support lead' }].filter((u) => u.displayName.toLowerCase().includes(q.toLowerCase())) }),
    assignOwner: (_p, accountId) => {
      calls.assign.push(accountId);
      return Promise.resolve({ ok: true });
    },
    ...over,
  };
  return { api, calls };
}

const renderReview = (api: Api) => render(<DraftReview api={api} runId="run-1" workType="Refund over policy limit" issueTypeId="10002" canStart onBack={() => undefined} onRestart={() => undefined} locale="en-US" />);

async function expectAccessible(container: HTMLElement): Promise<void> {
  const result = await axe.run(container, { resultTypes: ['violations'], rules: { 'color-contrast': { enabled: false } } });
  expect(result.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => `${v.id}: ${v.help}`)).toEqual([]);
}

/*
 * Waits that poll cheaply (BL-01 flake: a `findByRole` timed out at 1.9 s under a loaded runner).
 * `findByRole` recomputes the whole page's accessibility tree on every poll, so on this large page one
 * poll can outlast the 1 s budget. These wait on a cheap DOM condition, then resolve the role once.
 */
async function approveBar(): Promise<HTMLElement> {
  const bar = await screen.findByLabelText(en['draft.approveBarAria']);
  expect(bar.getAttribute('role')).toBe('region');
  return bar;
}

/** A button by its exact text, inside `scope` (default: the page). */
async function button(name: string, scope: HTMLElement = document.body): Promise<HTMLElement> {
  return within(scope).findByText(name, { selector: 'button' });
}

/** The open dialog, once it is in the DOM; `name` checks its accessible name. */
async function dialogEl(name?: string): Promise<HTMLElement> {
  await waitFor(() => expect(document.querySelector('[role="dialog"]')).not.toBeNull());
  return name === undefined ? screen.getByRole('dialog') : screen.getByRole('dialog', { name });
}

describe('review edits and approve', () => {
  it('the owner rewords a step and excludes one; approve sends both with baseN; success shows v1 approved', async () => {
    const { api, calls } = fakeApi();
    const { container } = renderReview(api);
    const bar = await approveBar();
    const triage = within(screen.getByRole('list', { name: en['path.listAria'] })).getAllByRole('listitem')[1] as HTMLElement;
    fireEvent.click(within(triage).getByRole('button', { name: 'Actions for step 2: Triage of case' }));
    fireEvent.click(within(triage).getByRole('button', { name: en['path.action.editWording'] }));
    const input = within(triage).getByRole('textbox', { name: 'Wording for Triage of case' });
    fireEvent.change(input, { target: { value: '  Check refund policy ' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(within(triage).getByText('Check refund policy')).toBeTruthy();
    expect(within(triage).getByText(en['labelSource.owner'])).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Actions for step 3: Refund issued to customer' }));
    fireEvent.click(screen.getByRole('button', { name: en['path.action.exclude'] }));
    expect(screen.getByText(en['path.excluded'])).toBeTruthy();
    expect(within(bar).getByText('2 changes since the draft')).toBeTruthy();
    fireEvent.click(within(bar).getByRole('button', { name: 'Approve v1' }));
    const dialog = await dialogEl('Approve v1?');
    await within(dialog).findByText('Found from 50 resolved cases. Steps and counts come from the event log.');
    expect(within(dialog).getByText(en['approve.approver.owner'])).toBeTruthy();
    expect(within(dialog).getByText('Rovo agents, MCP clients and skill.md get v1.')).toBeTruthy();
    await expectAccessible(container);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Approve v1' }));
    await screen.findByText('v1 approved');
    expect(calls.approve).toEqual([{ baseN: 0, edits: { wording: { 'status:10002': 'Check refund policy' }, rejected: ['status:10004'] } }]);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByText('Approved v1')).toBeTruthy();
    // The approved run is read-only: no approve bar and no row actions.
    expect(screen.queryByRole('region', { name: en['draft.approveBarAria'] })).toBeNull();
    expect(screen.queryByRole('button', { name: /^Actions for step/ })).toBeNull();
    expect(screen.getByText(/This draft is approved as v1/)).toBeTruthy();
    // Outside the dialog the approver is the role, not "you" (approve.md, M4-07).
    expect(screen.getByText(/^Approved by (the procedure owner|a project admin) from 50 cases$/)).toBeTruthy();
  });

  it('a skip link goes to the approve bar, and only while the bar is shown (draft-review.md, 2.4.1)', async () => {
    renderReview(fakeApi().api);
    const bar = await approveBar();
    const skip = screen.getByRole('link', { name: en['draft.skip.approve'] });
    expect(skip.getAttribute('href')).toBe(`#${bar.id}`);
    expect(bar.tabIndex).toBe(-1);
  });

  it('opening the run a current version was approved from is read-only', async () => {
    renderReview(fakeApi({ procedure: () => Promise.resolve({ ...proc('owner', 1), currentRunId: 'run-1' }) }).api);
    expect(await screen.findByText(/This draft is approved as v1/)).toBeTruthy();
    expect(screen.queryByRole('link', { name: en['draft.skip.approve'] })).toBeNull();
    expect(screen.getByText('Approved by a project admin from 50 cases')).toBeTruthy();
    expect(screen.queryByRole('region', { name: en['draft.approveBarAria'] })).toBeNull();
  });

  it('wording over 80 characters or with a control character is not saved; Esc cancels', async () => {
    expect(cleanWording('x'.repeat(81))).toBeNull();
    expect(cleanWording('a\nb')).toBeNull();
    expect(cleanWording('  ok  ')).toBe('ok');
    renderReview(fakeApi().api);
    fireEvent.click(await screen.findByLabelText('Actions for step 1: Case opened', { selector: 'button' }));
    fireEvent.click(screen.getByRole('button', { name: en['path.action.editWording'] }));
    const input = screen.getByRole('textbox');
    expect(input.getAttribute('maxlength')).toBe('80');
    fireEvent.change(input, { target: { value: '   ' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(screen.getByText(en['path.wordingError'])).toBeTruthy();
    fireEvent.keyDown(input, { key: 'Escape' });
    expect(screen.queryByRole('textbox')).toBeNull();
  });

  it('two approvals from the same base: the server says STALE_DRAFT and the dialog shows the reload message', async () => {
    const { api } = fakeApi({ approve: () => Promise.resolve({ ok: false, error: 'STALE_DRAFT', current: 1 }) });
    renderReview(api);
    fireEvent.click(await button('Approve v1'));
    const dialog = await dialogEl();
    fireEvent.click(await button('Approve v1', dialog));
    const alert = await within(dialog).findByRole('alert');
    expect(within(alert).getByText(en['approve.conflict.title'])).toBeTruthy();
    expect(within(dialog).getByText('v1 was approved while you were reviewing. Nothing was approved from this draft. Reload to see the latest version.')).toBeTruthy();
    expect(within(dialog).getByRole('button', { name: en['common.reload'] })).toBeTruthy();
  });

  it('two tabs: a tab loaded on base 0 after another tab approved v1 gets the reload message, never "Approve v2"', async () => {
    // The page loaded on base 0; meanwhile another tab approved v1, so the dialog's preview is on base 1.
    const { api, calls } = fakeApi({ preview: () => Promise.resolve({ ...PREVIEW, baseN: 1, next: 2 }) });
    renderReview(api);
    fireEvent.click(await button('Approve v1'));
    const dialog = await dialogEl();
    const alert = await within(dialog).findByRole('alert');
    expect(within(alert).getByText(en['approve.conflict.title'])).toBeTruthy();
    expect(within(dialog).queryByText('Approve v2?')).toBeNull();
    expect(within(dialog).queryByRole('button', { name: 'Approve v2' })).toBeNull();
    expect(within(dialog).getByRole('button', { name: en['common.reload'] })).toBeTruthy();
    expect(calls.approve).toEqual([]);
  });

  it('two tabs racing after the preview: approve sends the page base, and the server refusal shows the reload message', async () => {
    const sent: number[] = [];
    const { api } = fakeApi({
      approve: (_r, baseN) => {
        sent.push(baseN);
        return Promise.resolve({ ok: false, error: 'STALE_DRAFT', current: 1 });
      },
    });
    renderReview(api);
    fireEvent.click(await button('Approve v1'));
    const dialog = await dialogEl();
    fireEvent.click(await button('Approve v1', dialog));
    expect(within(await within(dialog).findByRole('alert')).getByText(en['approve.conflict.title'])).toBeTruthy();
    expect(sent).toEqual([0]);
  });

  it('not authorised, error and nothing-to-approve states', async () => {
    const forbidden = fakeApi({ approve: () => Promise.resolve(NF) });
    renderReview(forbidden.api);
    fireEvent.click(await button('Approve v1'));
    fireEvent.click(await button('Approve v1', await dialogEl()));
    expect(await screen.findByText(en['approve.forbidden.title'])).toBeTruthy();
    cleanup();
    renderReview(fakeApi({ approve: () => Promise.reject(new Error('down')) }).api);
    fireEvent.click(await button('Approve v1'));
    fireEvent.click(await button('Approve v1', await dialogEl()));
    expect(await screen.findByText(en['approve.error.title'])).toBeTruthy();
    expect(screen.getAllByRole('button', { name: 'Approve v1' }).length).toBeGreaterThan(0);
    cleanup();
    renderReview(fakeApi({ preview: () => Promise.resolve({ ok: false, error: 'bad_request', reason: 'nothing_to_approve' }) }).api);
    fireEvent.click(await button('Approve v1'));
    expect(await screen.findByText(en['approve.empty.title'])).toBeTruthy();
  });

  it('a viewer who is neither owner nor admin sees no actions and no approve bar (the server still enforces)', async () => {
    renderReview(fakeApi({ procedure: () => Promise.resolve(proc('user')) }).api);
    expect(await screen.findByText(en['draft.readOnly'])).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^Actions for step/ })).toBeNull();
    expect(screen.queryByRole('region', { name: en['draft.approveBarAria'] })).toBeNull();
    expect(screen.queryByRole('button', { name: en['admin.owners.change'] })).toBeNull();
  });
});

describe('version history', () => {
  it('lists versions with roles, dates in the viewer time zone and case counts, and the diff of the last two', async () => {
    const { container } = render(<VersionHistory workType="Refund over policy limit" api={fakeApi().api} procedureId="proc-1" retired={false} onBack={() => undefined} timeZone="UTC" locale="en-GB" />);
    expect(await screen.findByText('Approved by the procedure owner on 12 Dec 2026 at 15:04')).toBeTruthy();
    expect(screen.getByText('Approved by a project admin')).toBeTruthy();
    expect(screen.getByText('From 56 resolved cases')).toBeTruthy();
    // Each version button's name keeps its parts apart (not "v2CurrentApproved by…").
    const versions = within(screen.getByRole('navigation', { name: en['history.versions'] })).getAllByRole('button');
    expect(versions.map((b) => b.textContent)).toContainEqual(expect.stringMatching(/^v\d+ Current Approved by .+ From /));
    const table = screen.getByRole('table');
    expect(within(table).getAllByRole('row').map((r) => r.textContent)).toEqual(['ChangeStepv1v2', 'RewordedTriageTriage of case 50 of 50Check refund policy 50 of 50']);
    await expectAccessible(container);
  });

  it('empty, error and only-v1 states', async () => {
    render(<VersionHistory workType="Refund over policy limit" api={fakeApi({ versions: () => Promise.resolve({ versions: [], diff: null }) }).api} procedureId="proc-1" retired={false} onBack={() => undefined} />);
    expect(await screen.findByText(en['history.empty.title'])).toBeTruthy();
    cleanup();
    render(<VersionHistory workType="Refund over policy limit" api={fakeApi({ versions: () => Promise.reject(new Error('x')) }).api} procedureId="proc-1" retired={false} onBack={() => undefined} />);
    expect(await screen.findByText(en['history.error.title'])).toBeTruthy();
    cleanup();
    const one = { versions: [VERSIONS.versions[1]!], diff: null };
    render(<VersionHistory workType="Refund over policy limit" api={fakeApi({ versions: () => Promise.resolve(one) }).api} procedureId="proc-1" retired={false} onBack={() => undefined} />);
    expect(await screen.findByText(en['history.onlyV1'])).toBeTruthy();
  });
});

describe('owner picker', () => {
  it('a project admin searches, moves with the arrow keys, picks with Enter, and the owner is assigned', async () => {
    vi.useFakeTimers();
    const { api, calls } = fakeApi();
    const saved = vi.fn();
    const { container } = render(<OwnerPicker api={api} procedureId="proc-1" owner={{ kind: 'role', role: 'owner' }} canAssign onSaved={saved} />);
    expect(screen.getByText(en['home.owner.assigned'])).toBeTruthy(); // names off: "Owner assigned" (admin.md, M4-07)
    fireEvent.click(screen.getByRole('button', { name: en['admin.owners.change'] }));
    const box = screen.getByRole('combobox', { name: en['owner.searchLabel'] });
    expect(box.getAttribute('aria-expanded')).toBe('false');
    fireEvent.change(box, { target: { value: 'lead' } });
    await act(() => vi.advanceTimersByTimeAsync(SEARCH_DEBOUNCE_MS));
    // The options are exposed to assistive tech (BL-01 7883510083): an expanded combobox that controls a
    // listbox of options, a status line that announces the results, and no option active until the user moves.
    const list = screen.getByRole('listbox', { name: en['admin.owner.person'] });
    expect(box.getAttribute('aria-expanded')).toBe('true');
    expect(box.getAttribute('aria-controls')).toBe(list.id);
    expect(within(list).getAllByRole('option').map((o) => o.textContent)).toEqual(['Finance ops lead', 'Support lead']);
    expect(screen.getAllByRole('status')[0]?.textContent).toMatch(/^2 people found\./);
    expect(box.getAttribute('aria-activedescendant')).toBeNull();
    vi.useRealTimers(); // axe schedules with real timers
    await expectAccessible(container);
    fireEvent.keyDown(box, { key: 'ArrowDown' });
    expect(box.getAttribute('aria-activedescendant')).toBe(screen.getAllByRole('option')[0]?.id);
    fireEvent.keyDown(box, { key: 'ArrowDown' });
    expect(screen.getAllByRole('option')[1]?.getAttribute('aria-selected')).toBe('true');
    fireEvent.keyDown(box, { key: 'ArrowUp' });
    expect(screen.getAllByRole('option')[0]?.getAttribute('aria-selected')).toBe('true');
    fireEvent.keyDown(box, { key: 'Enter' });
    await act(() => Promise.resolve());
    expect(calls.assign).toEqual(['acc-10']);
    expect(saved).toHaveBeenCalledTimes(1);
  });

  it('keeps the options while a new search runs; the mouse highlights and picks one; Enter with nothing active picks nobody', async () => {
    vi.useFakeTimers();
    const { api, calls } = fakeApi();
    render(<OwnerPicker api={api} procedureId="proc-1" owner={null} canAssign onSaved={() => undefined} />);
    fireEvent.click(screen.getByRole('button', { name: en['admin.owners.assign'] }));
    const box = screen.getByRole('combobox', { name: en['owner.searchLabel'] });
    fireEvent.change(box, { target: { value: 'lea' } });
    await act(() => vi.advanceTimersByTimeAsync(SEARCH_DEBOUNCE_MS));
    fireEvent.keyDown(box, { key: 'Enter' });
    expect(calls.assign).toEqual([]);
    fireEvent.change(box, { target: { value: 'lead' } });
    expect(screen.getAllByRole('option')).toHaveLength(2); // no flicker to an empty list while searching
    await act(() => vi.advanceTimersByTimeAsync(SEARCH_DEBOUNCE_MS));
    const second = screen.getAllByRole('option')[1] as HTMLElement;
    fireEvent.mouseEnter(second);
    expect(second.getAttribute('aria-selected')).toBe('true');
    fireEvent.click(second);
    await act(() => vi.advanceTimersByTimeAsync(0));
    expect(calls.assign).toEqual(['acc-11']);
  });

  it('is read-only for everyone else, and names nobody when names are off', () => {
    render(<OwnerPicker api={fakeApi().api} procedureId="proc-1" owner={null} canAssign={false} onSaved={() => undefined} />);
    expect(screen.getByText(en['owner.none'])).toBeTruthy();
    expect(screen.queryByRole('button')).toBeNull();
  });
});

describe('history from the draft page', () => {
  it('opens from the header and goes back', async () => {
    renderReview(fakeApi({ procedure: () => Promise.resolve(proc('owner', 2)) }).api);
    fireEvent.click(await button(en['history.open']));
    expect(await screen.findByText(en['history.title'], { selector: 'h1, h2, h3' })).toBeTruthy();
    fireEvent.click(screen.getAllByRole('button', { name: 'Refund over policy limit' })[0] as HTMLElement);
    await waitFor(() => expect(screen.getByRole('heading', { name: 'Refund over policy limit' })).toBeTruthy());
    expect(screen.getByText('Approved v2')).toBeTruthy();
  });
});

describe('accepted comment activities (ADR-0032)', () => {
  const ACCEPTED = [{ afterStepKey: 'status:10001', label: 'Look up past refunds on the account', cases: 2 }];
  const line = 'Also done (accepted from comments, 2 cases): Look up past refunds on the account';

  it('the approve dialog lists the activity right after its step, unnumbered and without an evidence badge; the summary counts are unchanged', async () => {
    const { api } = fakeApi({ preview: () => Promise.resolve({ ...PREVIEW, accepted: ACCEPTED, acceptedChanges: [] }) });
    const { container } = renderReview(api);
    fireEvent.click(await button('Approve v1'));
    const dialog = await dialogEl('Approve v1?');
    const items = within(await within(dialog).findByRole('region', { name: en['approve.section.what'] })).getAllByRole('listitem');
    expect(items.map((li) => li.textContent)).toEqual(['1Case opened50 of 50 cases', line]);
    expect(items[1]?.querySelector('.count')).toBeNull();
    expect(within(dialog).getByText('4 steps, 1 split, 1 exception')).toBeTruthy();
    await expectAccessible(container);
  });

  it('"Changes from v1" shows an accepted activity added, even when no step changed', async () => {
    const preview = { ...PREVIEW, next: 2, baseN: 1, accepted: ACCEPTED, acceptedChanges: [{ ...ACCEPTED[0]!, kind: 'added' as const, step: 'Case opened' }] };
    renderReview(fakeApi({ procedure: () => Promise.resolve(proc('owner', 1)), preview: () => Promise.resolve(preview) }).api);
    fireEvent.click(await button('Approve v2'));
    const dialog = await dialogEl('Approve v2?');
    expect(await within(dialog).findByText(en['approve.section.changes'].replace('{previous}', '1'))).toBeTruthy();
    expect(within(dialog).getByText(en['diff.acceptedAdded'])).toBeTruthy();
    expect(within(dialog).queryByRole('table')).toBeNull();
  });

  it('the approved page lists the current version\'s accepted activities with their anchor step; none → no section', async () => {
    const { container } = renderReview(fakeApi({ procedure: () => Promise.resolve({ ...proc('owner', 1), currentRunId: 'run-1', currentAccepted: ACCEPTED }) }).api);
    const section = await screen.findByLabelText(en['accepted.section.title'], { selector: 'section, [role="region"]' });
    expect(within(section).getByText(line)).toBeTruthy();
    expect(within(section).getByText("After step: Case opened")).toBeTruthy();
    // The item shows "N cases", so the body says they aren't in the step counts, not "aren't counted" (BL-01 7792380608 item 5).
    expect(within(section).getByText(/aren't in the step counts\.$/)).toBeTruthy();
    await expectAccessible(container);
    cleanup();
    renderReview(fakeApi({ procedure: () => Promise.resolve({ ...proc('owner', 1), currentRunId: 'run-1' }) }).api);
    expect(await screen.findByText(/This draft is approved as v1/)).toBeTruthy();
    expect(screen.queryByRole('region', { name: en['accepted.section.title'] })).toBeNull();
  });

  it('the anchor is named with the label its step shows, on a line of its own after the activity', async () => {
    renderReview(fakeApi({ procedure: () => Promise.resolve({ ...proc('owner', 1), currentRunId: 'run-1', currentAccepted: [{ ...ACCEPTED[0]!, step: 'Open the case' }] }) }).api);
    const after = await screen.findByText('After step: Open the case');
    expect(after.className).toContain('accepted-after');
    expect(after.previousElementSibling?.textContent).toBe(line);
  });

  it('version history shows activities added or removed between versions; an older payload without the field renders as before', async () => {
    const versions: VersionsView = { ...VERSIONS, diff: { ...VERSIONS.diff!, rows: [], accepted: [{ ...ACCEPTED[0]!, kind: 'removed', step: 'Case opened' }] } };
    const { container } = render(<VersionHistory workType="Refund over policy limit" api={fakeApi({ versions: () => Promise.resolve(versions) }).api} procedureId="proc-1" retired={false} onBack={() => undefined} timeZone="UTC" locale="en-GB" />);
    expect(await screen.findByText(en['diff.acceptedRemoved'])).toBeTruthy();
    expect(screen.getByText(line)).toBeTruthy();
    expect(screen.queryByText(en['history.diff.none'])).toBeNull();
    await expectAccessible(container);
  });
});
