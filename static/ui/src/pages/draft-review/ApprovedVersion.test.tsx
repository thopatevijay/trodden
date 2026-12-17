// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import axe from 'axe-core';
import { afterEach, describe, expect, it } from 'vitest';
import type { Api } from '../../api';
import approvedFixture from './fixtures/procedure-get-approved.json';
import { DraftReview } from './index';
import type { ProcedureView, VersionPage } from './procedureTypes';
import { versionOrder, versionRows } from './version';

/**
 * M4-09: the approved view renders the stored version `procedure.get` serves (the fixture is that
 * resolver's own output: TRODJR v1 approved with an owner label edit, "In Progress" left out, and one
 * accepted comment activity). Opening or reloading the page never reads the run's draft.
 */
afterEach(cleanup);

const APPROVED = approvedFixture as ProcedureView;
const NF = { ok: false, error: 'not_found' } as const;

function fakeApi(procedure: () => Promise<ProcedureView | typeof NF>, over: Partial<Api> = {}) {
  const calls = { status: 0, draft: 0, procedure: 0, evidence: [] as { runId: string; target: unknown }[] };
  const api: Api = {
    listWorkTypes: () => new Promise(() => undefined),
    startDiscovery: () => Promise.resolve({ state: 'started', runId: 'run-2', existing: false }),
    status: () => {
      calls.status++;
      return Promise.resolve(NF);
    },
    draft: () => {
      calls.draft++;
      return Promise.resolve(NF);
    },
    evidence: (runId, target) => {
      calls.evidence.push({ runId, target });
      return new Promise(() => undefined);
    },
    openIssue: () => undefined,
    procedure: () => {
      calls.procedure++;
      return procedure();
    },
    preview: () => Promise.resolve(NF),
    approve: () => Promise.resolve(NF),
    versions: () => Promise.resolve(NF),
    searchUsers: () => Promise.resolve(NF),
    assignOwner: () => Promise.resolve(NF),
    ...over,
  };
  return { api, calls };
}

const renderAt = (api: Api, runId = 'run-trodjr') => render(<DraftReview api={api} runId={runId} workType="Task" issueTypeId="10002" canStart onBack={() => undefined} onRestart={() => undefined} locale="en-US" />);

async function expectAccessible(container: HTMLElement): Promise<void> {
  const result = await axe.run(container, { resultTypes: ['violations'], rules: { 'color-contrast': { enabled: false } } });
  const bad = result.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical');
  expect(bad.map((v) => `${v.id}: ${v.help}`)).toEqual([]);
}

describe('the approved view reads the stored version (M4-09)', () => {
  it('a reload shows the owner-edited label as "Edited by owner", no rejected step, the accepted activity; getDraft is never called', async () => {
    const { api, calls } = fakeApi(() => Promise.resolve(APPROVED));
    const { container } = renderAt(api);
    const owned = await screen.findByText('Refund closed by the owner');
    const row = owned.closest('li') as HTMLElement;
    expect(within(row).getByText('Edited by owner')).toBeTruthy();
    expect(within(row).getByText('Jira status: Done')).toBeTruthy();
    expect(within(row).queryByText('Suggested by LLM')).toBeNull();
    // "In Progress" was left out at approval: not on the page, though the run's draft has it.
    expect(screen.queryByText(/In Progress/)).toBeNull();
    expect(screen.getByText("Also done (accepted from comments, 2 cases): Review the account's prior refunds")).toBeTruthy();
    expect([...container.querySelectorAll('.path-step .step-label')].map((e) => e.textContent)).toEqual(['Backlog', 'Selected for Development', 'Refund closed by the owner']);
    expect(screen.getByText('Approved v1')).toBeTruthy();
    // A viewer who is neither owner nor admin is not told to find the procedure again (owner/admin only).
    expect(screen.getByText('v1 is approved. Only the procedure owner or a project admin can start a new version.')).toBeTruthy();
    expect(calls.draft).toBe(0);
    expect(calls.status).toBe(0);
    await expectAccessible(container);
  });

  it('evidence badges open the run the version was approved from', async () => {
    const { api, calls } = fakeApi(() => Promise.resolve(APPROVED));
    renderAt(api);
    const row = (await screen.findByText('Backlog')).closest('li') as HTMLElement;
    fireEvent.click(within(row).getByRole('button', { name: /60 of 60/ }));
    await waitFor(() => expect(calls.evidence).toEqual([{ runId: 'run-trodjr', target: { stepKey: 'status:10032' } }]));
  });

  it('a run that is not the current version\'s still loads its draft (draft view unchanged)', async () => {
    const { api, calls } = fakeApi(() => Promise.resolve(APPROVED));
    renderAt(api, 'run-other');
    await screen.findByText('Not found');
    expect(calls.status).toBe(1);
    expect(calls.draft).toBe(0);
  });

  it('loading, error and not-found states', async () => {
    const loading = fakeApi(() => new Promise(() => undefined));
    const { container, unmount } = renderAt(loading.api);
    expect(container.querySelector('[aria-busy="true"]')).not.toBeNull();
    expect(loading.calls.status + loading.calls.draft).toBe(0);
    unmount();
    const notFound = fakeApi(() => Promise.resolve(NF));
    renderAt(notFound.api);
    expect(await screen.findByText('Not found')).toBeTruthy();
    cleanup();
    const failing = fakeApi(() => Promise.reject(new Error('down')), { status: () => Promise.reject(new Error('down')) });
    const errored = renderAt(failing.api);
    expect(await screen.findByText("Couldn't load the draft")).toBeTruthy();
    await expectAccessible(errored.container);
  });
});

describe('version rows (M4-09)', () => {
  const step = (key: string, label: string, over: Partial<VersionPage['steps'][number]> = {}): VersionPage['steps'][number] => ({ key, number: 0, spine: null, label, source: 'llm', jiraName: key, team: null, condition: null, ownerDecides: false, n: 10, N: 10, ...over });
  const V: VersionPage = {
    n: 2,
    runId: 'run-9',
    fromCases: 50,
    steps: [
      step('status:1', 'Receive the request', { number: 1, spine: 1 }),
      step('status:2', 'Check the policy', { number: 2, spine: 2, source: 'owner' }),
      step('status:3', 'Finance approval', { number: 3, condition: 'Amount > 500', n: 9, N: 9 }),
      step('status:4', 'Legal check', { number: 4, condition: 'Account type = Business', n: 4, N: 5, team: 'Legal' }),
      step('status:5', 'Done', { number: 5, spine: 3, source: 'deterministic', jiraName: 'Done' }),
    ],
  };

  it('keeps the served order: branch steps after the spine step before them, unnumbered, with their own counts', () => {
    const rows = versionRows(V);
    expect(versionOrder(rows)).toEqual(V.steps.map((s) => s.label));
    expect(rows.map((r) => [r.number, r.splits.map((b) => [b.heading, b.badge.text, b.stepTeam])])).toEqual([
      [1, []],
      [2, [['When Amount > 500', '9 of 9', 'Team not recorded'], ['When Account type = Business', '4 of 5', 'Legal team']]],
      [3, []],
    ]);
    expect(rows[1]?.owner).toBe('Check the policy');
    expect(rows[1]?.splits.every((b) => b.otherwise === null)).toBe(true);
  });

  it('renders the categorical branch as a group named by its condition', async () => {
    const proc: ProcedureView = { ...APPROVED, currentRunId: 'run-9', current: 2, version: V };
    const { api } = fakeApi(() => Promise.resolve(proc));
    const { container } = renderAt(api, 'run-9');
    const arm = await screen.findByRole('group', { name: 'When Account type = Business' });
    expect(within(arm).getByText('Legal check')).toBeTruthy();
    await expectAccessible(container);
  });
});
