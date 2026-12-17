// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import axe from 'axe-core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import en from '../../i18n/en.json';
import { t } from '../../i18n/t';
import { APPROVED, AT_LAST, NO_READS, NO_VERSION, NOT_STARTED, OWNER_DECIDES, PARTIAL, READ_AT, RETIRED, SKIPPED, V2_ACCEPTED_UNDER_OWNER_DECIDES, V2_AT_FINANCE, V2_OWNER_DECIDES_AHEAD, V2_SMALL_AT_CHECK, WORKFLOW_CHANGED } from './fixtures';
import { AgentReadLine } from './AgentReadLine';
import { IssuePanel, SLOW_MS, TIMEOUT_MS } from './index';
import type { PanelApi, PanelView } from './types';

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const api = (answer: () => Promise<PanelView | { ok: false; error: 'not_found' }>): PanelApi & { calls: number } => {
  const a = { calls: 0, get: () => (a.calls++, answer()) };
  return a;
};
const never = <T,>() => new Promise<T>(() => undefined);

async function expectAccessible(container: HTMLElement): Promise<void> {
  const result = await axe.run(container, { resultTypes: ['violations'] });
  expect(result.violations.map((v) => v.id)).toEqual([]);
}

describe('IssuePanel (AC 5: every state from en.json)', () => {
  it('header: the title (h2) and "Approved v1", with "Now: step 2 of 6" and the next step', async () => {
    const { container } = render(<IssuePanel api={api(() => Promise.resolve(APPROVED))} timeZone="UTC" />);
    expect(await screen.findByText(en['issuePanel.title'], { selector: 'h2' })).toBeTruthy();
    expect(screen.getByText(t('status.approved', { version: 1 }))).toBeTruthy();
    expect(screen.getByRole('heading', { level: 3, name: t('issuePanel.now', { current: 2, total: 6 }) })).toBeTruthy();
    expect(screen.getByRole('heading', { level: 3, name: en['issuePanel.next'] })).toBeTruthy();
    expect(container.querySelector('.ip-next')?.textContent).toBe(`Get finance approval ${t('evidence.badgeLong', { n: 9, total: 9 })}`);
    // The storyboard's 2:15 beat: why the next step applies to this item.
    expect(screen.getByText(t('issuePanel.next.because', { field: 'Amount', value: '720', operator: '>', threshold: '500 USD' }))).toBeTruthy();
    expect(screen.getByText('Because Amount is 720 (> 500 USD)')).toBeTruthy();
    await expectAccessible(container);
  });

  it('steps: done, current (aria-current) and upcoming in order; an unnamed step falls back to its status ID', async () => {
    render(<IssuePanel api={api(() => Promise.resolve(APPROVED))} timeZone="UTC" />);
    const list = await screen.findByRole('list');
    const items = within(list).getAllByRole('listitem');
    expect(items.map((li) => li.querySelector('.ip-step-name')?.textContent)).toEqual(['Receive the refund request', 'Check the order and amount', 'Get finance approval', 'Run the legal check', 'Issue the refund', 'Close the request']);
    expect(items[0]?.textContent).toContain(en['issuePanel.step.done']);
    expect(items[1]?.getAttribute('aria-current')).toBe('step');
    expect(items[1]?.textContent).toContain(en['issuePanel.step.current']);
    expect(items[2]?.textContent).toContain(en['issuePanel.step.upcoming']);
    expect(screen.getByRole('heading', { level: 3, name: t('issuePanel.steps', { version: 1 }) })).toBeTruthy();
  });

  it('a step with no wording and no live name falls back to its status ID (never guessed, ADR-0024)', async () => {
    const steps = APPROVED.steps.map((st) => (st.statusId === '10001' ? { ...st, label: null } : st));
    render(<IssuePanel api={api(() => Promise.resolve({ ...APPROVED, steps }))} timeZone="UTC" />);
    expect(await screen.findByText(t('issuePanel.step.unnamed', { id: '10001' }))).toBeTruthy();
  });

  it('owner decides: one header, every option on its own row with its own taken-of-reached count, no "If not:"', async () => {
    const { container } = render(<IssuePanel api={api(() => Promise.resolve(OWNER_DECIDES))} timeZone="UTC" />);
    await screen.findAllByText(en['path.branch.ownerDecides']);
    expect([...container.querySelectorAll('.ip-arms li')].map((li) => li.textContent)).toEqual([
      `Get finance approval ${t('evidence.badgeLong', { n: 9, total: 50 })}`,
      `Issue the refund ${t('evidence.badgeLong', { n: 36, total: 50 })}`,
    ]);
    expect(screen.queryByText(/^If not/)).toBeNull();
    expect(screen.queryByText(/^Because /)).toBeNull();
    // The step list groups the options into one row; "of y" stays the served count (owner decision, #118).
    const rows = container.querySelectorAll('.ip-step-list > li');
    expect(rows).toHaveLength(4);
    expect(screen.getByRole('heading', { level: 3, name: t('issuePanel.now', { current: 2, total: 6 }) })).toBeTruthy();
    expect([...(rows[2]?.querySelectorAll('.ip-split-options li') ?? [])].map((li) => li.textContent)).toEqual(['Get finance approval', 'Issue the refund']);
    await expectAccessible(container);
  });

  it('v2 with an owner-decides step ahead (#30): 6 rows as served, Finance approval its own row and Next, the owner-decides step marked', async () => {
    const { container } = render(<IssuePanel api={api(() => Promise.resolve(V2_OWNER_DECIDES_AHEAD))} timeZone="UTC" />);
    expect(await screen.findByRole('heading', { level: 3, name: t('issuePanel.now', { current: 2, total: 6 }) })).toBeTruthy();
    expect(container.querySelector('.ip-next')?.textContent).toBe(`Get finance approval ${t('evidence.badgeLong', { n: 11, total: 11 })}`);
    expect(screen.getByText('Because Amount is 720 (> 500 USD)')).toBeTruthy();
    expect(container.querySelector('.ip-split')).toBeNull();
    const rows = [...container.querySelectorAll('.ip-step-list > li')];
    expect(rows.map((li) => li.querySelector('.ip-step-name')?.textContent)).toEqual(['Receive the refund request', 'Check the order and amount', 'Get finance approval', 'Run the legal check', 'Issue the refund', 'Close the request']);
    expect(rows[2]?.textContent).not.toContain(en['path.branch.ownerDecides']);
    expect(rows[3]?.querySelector('.ip-decides-mark')?.textContent).toBe(en['path.branch.ownerDecides']);
    expect(rows[3]?.querySelector('.ip-decides-mark [data-glyph="question-circle"]')).not.toBeNull();
    // Review #118 (1, 3): flat rows; the owner-decides row ahead names both arms with their counts at its decision point.
    expect(rows[3]?.querySelector('.ip-ahead')?.textContent).toBe(
      `${t('issuePanel.decides.after', { step: 'Get finance approval' })} Run the legal check ${t('evidence.badgeLong', { n: 2, total: 11 })} ${en['issuePanel.decides.or']} Issue the refund ${t('evidence.badgeLong', { n: 9, total: 11 })}`,
    );
    expect(container.querySelectorAll('.ip-decides-mark')).toHaveLength(1);
    await expectAccessible(container);
  });

  it('v2 at Finance approval (#118): the owner choice is next, and "of 6" stays the served count', async () => {
    const { container } = render(<IssuePanel api={api(() => Promise.resolve(V2_AT_FINANCE))} timeZone="UTC" />);
    expect(await screen.findByRole('heading', { level: 3, name: t('issuePanel.now', { current: 3, total: 6 }) })).toBeTruthy();
    expect([...container.querySelectorAll('.ip-arms li')].map((li) => li.textContent)).toEqual([
      `Run the legal check ${t('evidence.badgeLong', { n: 2, total: 11 })}`,
      `Issue the refund ${t('evidence.badgeLong', { n: 9, total: 11 })}`,
    ]);
    expect(container.querySelectorAll('.ip-step-list > li')).toHaveLength(5);
    // One marker everywhere (review #118, 2): under Next and on the grouped row; the hint under Next (7).
    expect([...container.querySelectorAll('.ip-decides-mark')].map((m) => m.textContent)).toEqual([en['path.branch.ownerDecides'], en['path.branch.ownerDecides']]);
    expect(screen.getByText(en['path.branch.ownerDecidesBody'])).toBeTruthy();
    expect(container.querySelector('.ip-split-others')).toBeNull(); // 2 + 9 of 11 add up
    await expectAccessible(container);
  });

  it('v2, the $50 item at Check: Finance approval does not apply, the owner choice is next, still "step 2 of 6"', async () => {
    const { container } = render(<IssuePanel api={api(() => Promise.resolve(V2_SMALL_AT_CHECK))} timeZone="UTC" />);
    expect(await screen.findByRole('heading', { level: 3, name: t('issuePanel.now', { current: 2, total: 6 }) })).toBeTruthy();
    expect([...container.querySelectorAll('.ip-arms li')].map((li) => li.textContent)).toEqual([
      `Run the legal check ${t('evidence.badgeLong', { n: 5, total: 60 })}`,
      `Issue the refund ${t('evidence.badgeLong', { n: 44, total: 60 })}`,
    ]);
    // Review #118 (4): the step that doesn't apply stays as a muted row saying why, so "of 6" is accounted for.
    const finance = [...container.querySelectorAll('.ip-step-list > li')][2];
    expect(finance?.classList.contains('ip-step-na')).toBe(true);
    expect(finance?.textContent).toContain(t('issuePanel.step.notApplies', { field: 'Amount', value: '50' }));
    expect(t('issuePanel.step.notApplies', { field: 'Amount', value: '50' })).toBe("Doesn't apply (Amount is 50)");
    // (5) 5 + 44 of 60: where the other 11 went, from the served counts.
    expect(container.querySelector('.ip-split-others')?.textContent).toBe(t('issuePanel.split.others', { count: 11, step: 'Get finance approval' }));
    expect(t('issuePanel.split.others', { count: 11, step: 'Get finance approval' })).toBe('11 others went to Get finance approval');
    await expectAccessible(container);
  });

  it('v2: an accepted activity shows under the owner-decides row it is anchored to', async () => {
    const { container } = render(<IssuePanel api={api(() => Promise.resolve(V2_ACCEPTED_UNDER_OWNER_DECIDES))} timeZone="UTC" />);
    // Review #118 (6): on an upcoming step the panel says "Usually also done"; the version surfaces keep "Also done".
    expect(await screen.findByText('Usually also done (accepted from comments, 3 cases): Log the contract clause')).toBeTruthy();
    const legal = [...container.querySelectorAll('.ip-step-list > li')][3];
    expect(legal?.textContent).toContain('Run the legal check');
    expect(legal?.textContent).toContain(en['path.branch.ownerDecides']);
    expect(legal?.querySelector('.ip-also')?.textContent).toContain('Log the contract clause');
    // Polish (3): the accepted activity sits straight under the label, before the arms line.
    expect(legal?.querySelector('.ip-also + .ip-ahead')).not.toBeNull();
    await expectAccessible(container);
  });

  it('at the last step: "This is the last step."; before any step: "Not started yet" with the first step next', async () => {
    render(<IssuePanel api={api(() => Promise.resolve(AT_LAST))} timeZone="UTC" />);
    expect(await screen.findByText(en['issuePanel.next.last'])).toBeTruthy();
    expect(screen.getByRole('heading', { level: 3, name: t('issuePanel.now', { current: 6, total: 6 }) })).toBeTruthy();
    // Every step before the current one is done (or "not done yet"), never upcoming.
    expect(screen.queryAllByText(en['issuePanel.step.upcoming'])).toHaveLength(0);
    cleanup();
    const { container } = render(<IssuePanel api={api(() => Promise.resolve(NOT_STARTED))} timeZone="UTC" />);
    expect(await screen.findByRole('heading', { level: 3, name: en['issuePanel.notStarted'] })).toBeTruthy();
    expect(container.querySelector('.ip-next')?.textContent).toContain('Receive the refund request');
  });

  it('partial: the procedure shows, Agents shows the reads error with Try again', async () => {
    const a = api(() => Promise.resolve(PARTIAL));
    const { container } = render(<IssuePanel api={a} timeZone="UTC" />);
    expect(await screen.findByText(en['issuePanel.reads.error'])).toBeTruthy();
    expect(screen.getByText(t('status.approved', { version: 1 }))).toBeTruthy();
    await expectAccessible(container);
    fireEvent.click(screen.getByRole('button', { name: en['common.retry'] }));
    await screen.findByText(en['issuePanel.reads.error']);
    expect(a.calls).toBe(2);
  });

  it('a skipped step is marked "Not done yet", without blame', async () => {
    const { container } = render(<IssuePanel api={api(() => Promise.resolve(SKIPPED))} timeZone="UTC" />);
    await screen.findByRole('list');
    expect(container.querySelectorAll('.ip-step-note')).toHaveLength(2);
    expect(screen.getAllByText(en['issuePanel.step.skipped'])).toHaveLength(2);
    expect(screen.getByRole('heading', { level: 3, name: t('issuePanel.now', { current: 5, total: 6 }) })).toBeTruthy();
  });

  it('audit line: "Rovo agent read v1 at …" in the viewer time zone, in a <time> element; no name without onBehalf', async () => {
    const { container } = render(<IssuePanel api={api(() => Promise.resolve(APPROVED))} timeZone="Asia/Kolkata" />);
    await screen.findByRole('heading', { level: 3, name: en['issuePanel.agents'] });
    const time = container.querySelector('time');
    expect(time?.getAttribute('datetime')).toBe(new Date(READ_AT).toISOString());
    const kolkata = new Intl.DateTimeFormat(undefined, { timeStyle: 'short', timeZone: 'Asia/Kolkata' }).format(READ_AT);
    expect(kolkata).toMatch(/4:12|16:12/);
    // The date and time stay together with non-breaking spaces (M4-07); compare the words.
    const words = (time?.textContent ?? '').replace(/\u00a0/g, ' ');
    expect(words).toContain(`Rovo agent read v1`);
    expect(words).toContain(kolkata.replace(/\u202f|\u00a0/g, ' '));
    expect(time?.textContent).toMatch(/at\u00a0/);
    expect(container.querySelector('.ip-read-who')).toBeNull();
  });

  it('"workflow changed since v1" when the status is not in the version, with the live status name', async () => {
    const { container } = render(<IssuePanel api={api(() => Promise.resolve(WORKFLOW_CHANGED))} timeZone="UTC" />);
    expect(await screen.findByText(t('status.workflowChanged', { version: 1 }))).toBeTruthy();
    const status = screen.getByText('Waiting for customer');
    expect(status.tagName).toBe('STRONG'); // the status name is marked (M4-07)
    expect(status.parentElement?.textContent).toBe(t('issuePanel.unknown.body', { status: 'Waiting for customer', version: 1 }));
    expect(screen.queryByRole('heading', { name: en['issuePanel.next'] })).toBeNull();
    await expectAccessible(container);
  });

  it('no approved version yet: the empty title and body, "No approved procedure" status', async () => {
    const { container } = render(<IssuePanel api={api(() => Promise.resolve(NO_VERSION))} timeZone="UTC" />);
    expect(await screen.findByRole('heading', { level: 3, name: en['issuePanel.empty.title'] })).toBeTruthy();
    expect(screen.getByText(en['issuePanel.empty.body'])).toBeTruthy();
    expect(screen.getByText(en['status.noApproved'])).toBeTruthy();
    expect(screen.getByText(en['issuePanel.reads.none'])).toBeTruthy();
    await expectAccessible(container);
  });

  it('retired: says agents get no approved procedure', async () => {
    render(<IssuePanel api={api(() => Promise.resolve(RETIRED))} timeZone="UTC" />);
    expect(await screen.findByRole('heading', { level: 3, name: en['issuePanel.retired.title'] })).toBeTruthy();
    expect(screen.getByText(en['issuePanel.retired.body'])).toBeTruthy();
  });

  it('no agent reads: "No agent has read the procedure for this item."', async () => {
    render(<IssuePanel api={api(() => Promise.resolve(NO_READS))} timeZone="UTC" />);
    expect(await screen.findByText(en['issuePanel.reads.none'])).toBeTruthy();
  });

  it('loading: the title and 3 skeleton lines at once; the slow caption at 2 s; the error state at 8 s', async () => {
    vi.useFakeTimers();
    const { container } = render(<IssuePanel api={api(never)} timeZone="UTC" />);
    expect(screen.getByRole('heading', { level: 2, name: en['issuePanel.title'] })).toBeTruthy();
    expect(container.querySelectorAll('.skeleton')).toHaveLength(3);
    expect(screen.queryByText(en['common.loading.slow'])).toBeNull();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(SLOW_MS);
    });
    expect(screen.getByText(en['common.loading.slow'])).toBeTruthy();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(TIMEOUT_MS - SLOW_MS);
    });
    expect(screen.getByText(en['issuePanel.error.title'])).toBeTruthy();
  });

  it('error: the compact error block, and Try again loads once more', async () => {
    let fail = true;
    const a = api(() => (fail ? Promise.reject(new Error('jira')) : Promise.resolve(APPROVED)));
    const { container } = render(<IssuePanel api={a} timeZone="UTC" />);
    expect(await screen.findByRole('heading', { level: 3, name: en['issuePanel.error.title'] })).toBeTruthy();
    expect(screen.getByText(en['issuePanel.error.body'])).toBeTruthy();
    await expectAccessible(container);
    fail = false;
    fireEvent.click(screen.getByRole('button', { name: en['common.retry'] }));
    expect(await screen.findByText(t('status.approved', { version: 1 }))).toBeTruthy();
    expect(a.calls).toBe(2);
  });

  it('not found (no access): the neutral not-found message, never the procedure', async () => {
    render(<IssuePanel api={api(() => Promise.resolve({ ok: false, error: 'not_found' }))} timeZone="UTC" />);
    expect(await screen.findByText(en['common.notFound.title'])).toBeTruthy();
    expect(screen.getByText(en['issuePanel.notFound.body'])).toBeTruthy();
    expect(screen.queryByRole('list')).toBeNull();
  });
});

describe('AgentReadLine', () => {
  it('surfaces read "MCP client" and "skill.md download"; the date shows when the read was not today', () => {
    const { rerender, container } = render(<AgentReadLine read={{ at: READ_AT, surface: 'mcp', versionN: 2 }} timeZone="UTC" now={READ_AT + 60_000} />);
    const words = (): string => (container.textContent ?? '').replace(/\u00a0/g, ' ');
    expect(words()).toMatch(/^MCP client read v2 at /);
    rerender(<AgentReadLine read={{ at: READ_AT, surface: 'skill_md', versionN: 1 }} timeZone="UTC" now={READ_AT + 3 * 86_400_000} />);
    const date = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeZone: 'UTC' }).format(READ_AT);
    expect(words()).toContain(`skill.md download read v1 on ${date.replace(/\u00a0/g, ' ')} at `);
  });

  it('names the person only when the payload carries onBehalf (Show names on)', () => {
    const { container } = render(<AgentReadLine read={{ at: READ_AT, surface: 'action', versionN: 1, onBehalf: 'Priya' }} timeZone="UTC" now={READ_AT} />);
    expect(container.querySelector('.ip-read-who')?.textContent).toBe(` ${t('issuePanel.reads.onBehalf', { name: 'Priya' })}`);
  });
});

describe('accepted comment activities (ADR-0032)', () => {
  it('shows "Also done (accepted from comments, N cases)" under its step; the step count and order are unchanged', async () => {
    const view: PanelView = { ...APPROVED, steps: APPROVED.steps.map((st) => (st.statusId === '10402' ? { ...st, alsoDone: [{ label: "Review the account's prior refunds", cases: 5 }] } : st)) };
    const { container } = render(<IssuePanel api={api(() => Promise.resolve(view))} timeZone="UTC" />);
    expect(await screen.findByText("Also done (accepted from comments, 5 cases): Review the account's prior refunds")).toBeTruthy();
    expect([...container.querySelectorAll('.ip-step-list > li')].map((li) => li.querySelector('.ip-step-name')?.textContent)).toEqual(['Receive the refund request', 'Check the order and amount', 'Get finance approval', 'Run the legal check', 'Issue the refund', 'Close the request']);
    expect(screen.getByRole('heading', { level: 3, name: t('issuePanel.now', { current: 2, total: 6 }) })).toBeTruthy();
    await expectAccessible(container);
  });
});
