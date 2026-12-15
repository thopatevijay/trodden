// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import axe from 'axe-core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { t } from '../../../i18n/t';
import { SuggestionsSection } from './SuggestionsSection';
import type { DecideAction, DecideBad, SettingView, SuggestionsApi, SuggestionsView } from './suggestionsApi';
import type { NotFound } from '../../../api';
import { ApproveBar } from '../../../pages/draft-review/approval';

afterEach(cleanup);

async function expectAccessible(container: HTMLElement): Promise<void> {
  const result = await axe.run(container, { resultTypes: ['violations'] });
  expect(result.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => `${v.id}: ${v.help}`)).toEqual([]);
}

const never = <T,>() => new Promise<T>(() => undefined);
const flush = () => act(() => Promise.resolve());
const HTML = '<img src=x onerror="alert(1)"><b>Refund now</b>';

const READY: SuggestionsView = {
  ok: true,
  runId: 'run-1',
  on: true,
  state: 'ready',
  reason: null,
  sampled: 50,
  canDecide: true,
  items: [
    { idx: 0, label: 'Look up past refunds on the account', afterStepKey: 'status:10402', afterStep: 'Check order and amount', k: 2, quote: "Checked the account's refund history before sending", sources: [{ issueId: '70003', issueKey: 'TROD-4' }, { issueId: '70004', issueKey: null }], decision: 'pending' },
    { idx: 1, label: '<script>alert(1)</script> Review the note', afterStepKey: 'status:10403', afterStep: 'Finance approval', k: 1, quote: HTML, sources: [{ issueId: '70020', issueKey: 'TROD-21' }], decision: 'pending' },
    { idx: 2, label: 'Call the customer back', afterStepKey: 'status:10405', afterStep: 'Issue refund', k: 1, quote: null, sources: [{ issueId: '70021', issueKey: null }], decision: 'accepted' },
  ],
};

type ListAnswer = SuggestionsView | (() => Promise<SuggestionsView | NotFound>);

function apiWith(list: ListAnswer, over: Partial<SuggestionsApi> = {}) {
  const calls: string[] = [];
  const answer = typeof list === 'function' ? list : () => Promise.resolve(list);
  const api: SuggestionsApi = {
    list: (runId) => (calls.push(`list:${runId}`), answer()),
    decide: over.decide ?? ((runId, idx, action: DecideAction) => (calls.push(`decide:${runId}:${idx}:${action}`), Promise.resolve({ ...READY, items: READY.items.map((i) => (i.idx === idx ? { ...i, decision: action === 'accept' ? 'accepted' : action === 'reject' ? 'rejected' : 'pending' } : i)) } as SuggestionsView))),
    setting: over.setting ?? ((runId, on) => (calls.push(`setting:${runId}:${String(on)}`), Promise.resolve({ ok: true, on: on === true, canChange: true } as SettingView))),
  };
  return { api, calls };
}

async function show(list: ListAnswer, opts: { editable?: boolean; over?: Partial<SuggestionsApi> } = {}) {
  const made = apiWith(list, opts.over);
  const r = render(<SuggestionsSection api={made.api} runId="run-1" editable={opts.editable ?? true} pollMs={10} />);
  await flush();
  return { ...made, ...r };
}

describe('Suggested from comments: states', () => {
  it('loading: skeletons under the section heading', async () => {
    const { container } = await show(never);
    expect(screen.getByRole('heading', { level: 2, name: t('suggestions.title') })).toBeTruthy();
    expect(container.querySelectorAll('.skeleton')).toHaveLength(2);
    await expectAccessible(container);
  });

  it('loading past 2 s: the slow message joins the skeletons', async () => {
    vi.useFakeTimers();
    try {
      await show(never);
      expect(screen.queryByText(t('common.loading.slow'))).toBeNull();
      act(() => void vi.advanceTimersByTime(2_000));
      expect(screen.getByRole('status').textContent).toBe(t('common.loading.slow'));
    } finally {
      vi.useRealTimers();
    }
  });

  it('notices are section messages headed under the section (components.md §11)', async () => {
    await show(() => Promise.reject(new Error('x')));
    expect(screen.getByRole('heading', { level: 3, name: t('suggestions.error') })).toBeTruthy();
    cleanup();
    await show({ ...READY, state: 'unavailable', reason: 'kill_switch', items: [] });
    expect(screen.getByRole('heading', { level: 3, name: t('suggestions.unavailableTitle') })).toBeTruthy();
  });

  it('error: message and Retry, which reloads', async () => {
    let fail = true;
    const { container, calls } = await show(() => (fail ? Promise.reject(new Error('x')) : Promise.resolve(READY)));
    expect(screen.getByText(t('suggestions.error'))).toBeTruthy();
    await expectAccessible(container);
    fail = false;
    fireEvent.click(screen.getByRole('button', { name: t('common.retry') }));
    await flush();
    expect(calls).toEqual(['list:run-1', 'list:run-1']);
    expect(screen.getByText(READY.items[0]?.label ?? '')).toBeTruthy();
  });

  it('a not-found answer shows the error state, not a blank section', async () => {
    await show(() => Promise.resolve({ ok: false, error: 'not_found' }));
    expect(screen.getByText(t('suggestions.error'))).toBeTruthy();
  });

  it('suggestions off: says so, with the setting off; the owner turns it on and it reloads', async () => {
    const { container, calls } = await show({ ...READY, on: false, state: 'off', items: [] });
    expect(screen.getByText(t('exceptions.commentsOff'))).toBeTruthy();
    const toggle = screen.getByLabelText(t('suggestions.setting.label'));
    expect((toggle as HTMLInputElement).checked).toBe(false);
    await expectAccessible(container);
    fireEvent.click(toggle);
    await flush();
    expect(calls).toEqual(['list:run-1', 'setting:run-1:true', 'list:run-1']);
  });

  it('setting save failed: the error is announced and the setting is unchanged', async () => {
    const { container } = await show({ ...READY, on: false, state: 'off', items: [] }, { over: { setting: () => Promise.reject(new Error('x')) } });
    fireEvent.click(screen.getByLabelText(t('suggestions.setting.label')));
    await flush();
    expect(screen.getByText(t('suggestions.setting.saveError'))).toBeTruthy();
    await expectAccessible(container);
  });

  it('reading comments: a status line, polled until ready', async () => {
    let n = 0;
    const { container } = await show(() => Promise.resolve(n++ < 1 ? { ...READY, state: 'pending', sampled: 0, items: [] } : READY));
    expect(screen.getByRole('status').textContent).toBe(t('suggestions.pending'));
    await expectAccessible(container);
    await act(() => new Promise((r) => setTimeout(r, 30)));
    expect(screen.getByText(READY.items[0]?.label ?? '')).toBeTruthy();
  });

  it('LLM unavailable: the paused, cap and generic messages', async () => {
    for (const [reason, key] of [['kill_switch', 'suggestions.paused'], ['cap_reached', 'draft.llm.reason.cap'], ['timeout', 'suggestions.unavailable']] as const) {
      const { container } = await show({ ...READY, state: 'unavailable', reason, items: [] });
      expect(screen.getByText(t(key))).toBeTruthy();
      await expectAccessible(container);
      cleanup();
    }
  });

  it('empty: no suggestions on these cases', async () => {
    const { container } = await show({ ...READY, items: [] });
    expect(screen.getByText(t('suggestions.empty'))).toBeTruthy();
    await expectAccessible(container);
  });
});

describe('Suggested from comments: items', () => {
  it('shows the label marked as suggested, where it goes, the quote, the source keys and "k of n sampled"', async () => {
    const { container } = await show(READY);
    expect(screen.getAllByText(t('labelSource.comments'))).toHaveLength(3);
    expect(screen.getByText(t('suggestions.after', { step: 'Check order and amount' }))).toBeTruthy();
    expect(screen.getByText(t('suggestions.support', { k: 2, n: 50 }))).toBeTruthy();
    expect(screen.getByText("Checked the account's refund history before sending")).toBeTruthy();
    expect(screen.getByText(t('suggestions.noQuote'))).toBeTruthy();
    expect(screen.getByText(t('accept.pendingCount', { count: 2 }))).toBeTruthy();
    await expectAccessible(container);
  });

  it('the quote renders as literal text: an HTML payload stays visible text', async () => {
    const { container } = await show(READY);
    expect(screen.getByText(HTML)).toBeTruthy();
    expect(screen.getByText('<script>alert(1)</script> Review the note')).toBeTruthy();
    expect(container.querySelector('img')).toBeNull();
    expect(container.querySelector('b')).toBeNull();
    expect(container.querySelector('script')).toBeNull();
  });

  it('no bulk-accept control: one Accept and one Dismiss per pending item, each named for its item', async () => {
    await show(READY);
    const buttons = screen.getAllByRole('button');
    expect(buttons.filter((b) => /\ball\b/i.test(b.textContent ?? '') || /\ball\b/i.test(b.getAttribute('aria-label') ?? ''))).toEqual([]);
    const accepts = screen.getAllByRole('button', { name: /^Accept: / });
    expect(accepts.map((b) => b.getAttribute('aria-label'))).toEqual([t('accept.acceptAria', { item: READY.items[0]?.label ?? '' }), t('accept.acceptAria', { item: READY.items[1]?.label ?? '' })]);
    expect(screen.getAllByRole('button', { name: /^Dismiss: / })).toHaveLength(2);
    expect(screen.getByRole('button', { name: t('accept.undoAria', { item: 'Call the customer back' }) })).toBeTruthy();
  });

  it('Accept decides that one item only, then shows Accepted with Undo', async () => {
    const { calls } = await show(READY);
    fireEvent.click(screen.getByRole('button', { name: t('accept.acceptAria', { item: READY.items[0]?.label ?? '' }) }));
    await flush();
    expect(calls.filter((c) => c.startsWith('decide'))).toEqual(['decide:run-1:0:accept']);
    expect(screen.getAllByText(t('accept.accepted'))).toHaveLength(2);
    expect(screen.getByRole('button', { name: t('accept.undoAria', { item: READY.items[0]?.label ?? '' }) })).toBeTruthy();
  });

  it('Dismiss stores the decision for that item', async () => {
    const { calls } = await show(READY);
    fireEvent.click(screen.getByRole('button', { name: t('accept.dismissAria', { item: READY.items[1]?.label ?? '' }) }));
    await flush();
    expect(calls.filter((c) => c.startsWith('decide'))).toEqual(['decide:run-1:1:reject']);
    expect(screen.getByText(t('accept.dismissed'))).toBeTruthy();
  });

  it('saving: the pressed button shows loading and keeps focus; only its sibling is disabled', async () => {
    const sent: string[] = [];
    const { container } = await show(READY, { over: { decide: (_r, idx, a) => (sent.push(`${idx}:${a}`), never()) } });
    const accept = () => screen.getByRole<HTMLButtonElement>('button', { name: t('accept.acceptAria', { item: READY.items[0]?.label ?? '' }) });
    accept().focus();
    fireEvent.click(accept());
    await flush();
    expect([accept().disabled, accept().getAttribute('aria-disabled'), accept().getAttribute('aria-busy')]).toEqual([false, 'true', 'true']);
    expect(accept().className).toContain('is-loading');
    expect(document.activeElement).toBe(accept());
    expect(screen.getByRole<HTMLButtonElement>('button', { name: t('accept.dismissAria', { item: READY.items[0]?.label ?? '' }) }).disabled).toBe(true);
    expect(screen.getByRole<HTMLButtonElement>('button', { name: t('accept.acceptAria', { item: READY.items[1]?.label ?? '' }) }).disabled).toBe(false);
    fireEvent.click(accept());
    expect(sent).toEqual(['0:accept']);
    expect(screen.getByText(t('accept.saving')).className).toBe('visually-hidden');
    await expectAccessible(container);
  });

  it('save failed: inline message and Retry, which sends the same single decision again', async () => {
    let fail = true;
    const sent: string[] = [];
    const decide = (_r: string, idx: number, action: DecideAction) => (sent.push(`${idx}:${action}`), fail ? Promise.reject(new Error('x')) : Promise.resolve(READY));
    const { container } = await show(READY, { over: { decide } });
    fireEvent.click(screen.getByRole('button', { name: t('accept.dismissAria', { item: READY.items[0]?.label ?? '' }) }));
    await flush();
    expect(screen.getByText(t('accept.saveFailed'))).toBeTruthy();
    await expectAccessible(container);
    fail = false;
    fireEvent.click(screen.getByRole('button', { name: t('common.retry') }));
    await flush();
    expect(sent).toEqual(['0:reject', '0:reject']);
  });

  it('a source the decider cannot see: the refusal says why', async () => {
    const bad: DecideBad = { ok: false, error: 'bad_request', reason: 'source_not_found' };
    await show(READY, { over: { decide: () => Promise.resolve(bad) } });
    fireEvent.click(screen.getByRole('button', { name: t('accept.acceptAria', { item: READY.items[0]?.label ?? '' }) }));
    await flush();
    expect(screen.getByText(t('suggestions.sourceNotFound'))).toBeTruthy();
  });

  it('read-only (not owner or admin, or an approved draft): no decision controls, the setting is disabled', async () => {
    for (const opts of [{ view: { ...READY, canDecide: false }, editable: true }, { view: READY, editable: false }]) {
      const { container } = await show(opts.view, { editable: opts.editable });
      expect(screen.queryAllByRole('button', { name: /^(Accept|Dismiss|Undo): / })).toEqual([]);
      expect(screen.getByLabelText<HTMLInputElement>(t('suggestions.setting.label')).disabled).toBe(true);
      await expectAccessible(container);
      cleanup();
    }
  });
});

describe('Suggested from comments: review fixes', () => {
  it('"k of n sampled" is an evidence badge that opens the distinct cases: keys open the issue, hidden ones are counted', async () => {
    const opened: string[] = [];
    const made = apiWith(READY);
    const { container } = render(<SuggestionsSection api={made.api} runId="run-1" editable openIssue={(k) => opened.push(k)} />);
    await flush();
    const badge = screen.getByRole('button', { name: t('suggestions.support', { k: 2, n: 50 }) });
    expect(badge.getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(badge);
    expect(badge.getAttribute('aria-expanded')).toBe('true');
    fireEvent.click(screen.getByRole('button', { name: 'TROD-4' }));
    expect(opened).toEqual(['TROD-4']);
    expect(screen.getAllByText(t('suggestions.sourceHidden', { count: 1 })).length).toBeGreaterThan(0);
    await expectAccessible(container);
  });

  it('"After …" names the step as labelled on the page when the draft provides it', async () => {
    const made = apiWith(READY);
    render(<SuggestionsSection api={made.api} runId="run-1" editable stepLabels={new Map([['status:10402', 'Triage of case']])} />);
    await flush();
    expect(screen.getByText(t('suggestions.after', { step: 'Triage of case' }))).toBeTruthy();
    expect(screen.getByText(t('suggestions.after', { step: 'Finance approval' }))).toBeTruthy();
  });

  it('reports the setting and the pending count for the approve bar and the honesty line', async () => {
    const seen: { on: boolean; pending: number }[] = [];
    const made = apiWith(READY);
    render(<SuggestionsSection api={made.api} runId="run-1" editable onSummary={(x) => seen.push(x)} />);
    await flush();
    expect(seen[seen.length - 1]).toEqual({ on: true, pending: 2 });
    fireEvent.click(screen.getByRole('button', { name: t('accept.acceptAria', { item: READY.items[0]?.label ?? '' }) }));
    await flush();
    expect(seen[seen.length - 1]).toEqual({ on: true, pending: 1 });
  });

  it('read-only viewers get a neutral note, no pending line, and the setting state as text', async () => {
    await show({ ...READY, canDecide: false });
    expect(screen.getByText(t('suggestions.setting.helpOnReadOnly'))).toBeTruthy();
    expect(screen.queryByText(t('accept.pendingCount', { count: 2 }))).toBeNull();
    expect(screen.getByText(t('suggestions.setting.stateOn'))).toBeTruthy();
  });
});

describe('approve bar pending count (components.md §13)', () => {
  it('shows the pending suggestions on the left, long and short forms, only when above 0', () => {
    const { rerender } = render(<ApproveBar next={1} changes={0} pending={3} onApprove={() => undefined} />);
    expect(screen.getByText(t('accept.pendingCount', { count: 3 }))).toBeTruthy();
    expect(screen.getByText(t('accept.pendingCountShort', { count: 3 }))).toBeTruthy();
    rerender(<ApproveBar next={1} changes={0} pending={0} onApprove={() => undefined} />);
    expect(screen.queryByText(t('accept.pendingCountShort', { count: 0 }))).toBeNull();
  });
});
