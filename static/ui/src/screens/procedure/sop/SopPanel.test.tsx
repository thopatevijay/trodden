// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import axe from 'axe-core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Api } from '../../../api';
import { t } from '../../../i18n/t';
import { EMPTY, fallbackView, mappedStatus, recordedView } from './fixtures';
import { REFUND_SOP } from './shared';
import { FILE_MAX_BYTES } from './SopInput';
import { POLL_MS, SopPanel } from './SopPanel';
import type { Decision, SopApi, SopStatus, SopView } from './sopApi';

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

async function expectAccessible(container: HTMLElement): Promise<void> {
  const result = await axe.run(container, { resultTypes: ['violations'] });
  expect(result.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => `${v.id}: ${v.help}`)).toEqual([]);
}
const never = <T,>() => new Promise<T>(() => undefined);
const flush = () => act(() => Promise.resolve());
const api = { evidence: never, openIssue: () => undefined } as unknown as Api;


function sopApi(views: (SopView | Error)[], opts: { status?: SopStatus } = {}) {
  const calls: string[] = [];
  const decisions: { sentence: number; d: Decision }[] = [];
  const next = () => {
    const v = views.length > 1 ? views.shift() : views[0];
    return v instanceof Error || v === undefined ? Promise.reject(v ?? new Error('none')) : Promise.resolve(v);
  };
  const s: SopApi = {
    status: () => (calls.push('status'), Promise.resolve(opts.status ?? mappedStatus('llm'))),
    get: () => (calls.push('get'), next()),
    save: (_p, text) => (calls.push(`save:${text.length}`), Promise.resolve({ ok: true, state: 'mapping', rev: 1, sentences: 5, source: null, reason: null })),
    decide: (_p, _rev, sentence, d) => (calls.push(`decide:${sentence}:${d.action}`), decisions.push({ sentence, d }), next()),
    clear: () => Promise.resolve({ ok: true }),
  };
  return { s, calls, decisions };
}

async function show(s: SopApi, isSample = true) {
  const r = render(<SopPanel api={api} sop={s} procedureId="proc-1" runId="run-1" isSample={isSample} />);
  await flush();
  return r;
}

describe('SopPanel states', () => {
  it('loading: skeletons under the panel heading', async () => {
    const { container } = await show({ ...sopApi([]).s, get: never });
    expect(screen.getByRole('heading', { level: 2, name: t('sop.title') })).toBeTruthy();
    expect(container.querySelectorAll('.skeleton')).toHaveLength(3);
    await expectAccessible(container);
  });

  it('empty: what pasting does, the paste box with counters, a file picker, and "Use the sample SOP" on the sample only', async () => {
    const { s, calls } = sopApi([EMPTY]);
    const { container } = await show(s);
    expect(screen.getByText(t('sop.empty.title'))).toBeTruthy();
    expect(screen.getByText(t('sop.empty.body'))).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: t('sop.sample') }));
    const area = screen.getByLabelText<HTMLTextAreaElement>(t('sop.paste.label'));
    expect(area.value).toBe(REFUND_SOP);
    expect(screen.getByText(t('sop.paste.counter', { chars: [...REFUND_SOP].length, max: 20_000, sentences: 5 }))).toBeTruthy();
    expect(screen.getByLabelText(t('sop.file.label'))).toBeTruthy();
    await expectAccessible(container);
    fireEvent.click(screen.getByRole('button', { name: t('sop.compare') }));
    await flush();
    expect(calls).toContain(`save:${REFUND_SOP.length}`);
    cleanup();
    await show(sopApi([EMPTY]).s, false);
    expect(screen.queryByRole('button', { name: t('sop.sample') })).toBeNull();
  });

  it('over a cap: an inline error, and Compare is disabled; empty text asks for text first', async () => {
    const { s, calls } = sopApi([EMPTY]);
    await show(s);
    const area = screen.getByLabelText(t('sop.paste.label'));
    fireEvent.change(area, { target: { value: 'x'.repeat(20_001) } });
    expect(screen.getByRole('alert').textContent).toBe(t('sop.paste.overChars', { chars: 20_001, max: 20_000 }));
    expect(screen.getByRole<HTMLButtonElement>('button', { name: t('sop.compare') }).disabled).toBe(true);
    fireEvent.change(area, { target: { value: Array.from({ length: 151 }, (_, i) => `Step ${i}.`).join('\n') } });
    expect(screen.getByRole('alert').textContent).toBe(t('sop.paste.overSentences', { sentences: 151, max: 150 }));
    fireEvent.change(area, { target: { value: '' } });
    fireEvent.click(screen.getByRole('button', { name: t('sop.compare') }));
    expect(screen.getByRole('alert').textContent).toBe(t('sop.paste.empty'));
    expect(calls.filter((c) => c.startsWith('save'))).toEqual([]);
  });

  it('loading (mapping in progress): "Matching sentences to steps", sop.status polled every 2 s, then the view reloads', async () => {
    vi.useFakeTimers();
    const mapping: SopView = { ...EMPTY, state: 'mapping', rev: 1 };
    const statuses: SopStatus[] = [{ ok: true, state: 'mapping', rev: 1, sentences: 5, source: null, reason: null }, mappedStatus('llm')];
    const { s, calls } = sopApi([mapping, recordedView(false)]);
    const status = vi.fn(() => Promise.resolve(statuses.shift() ?? mappedStatus('llm')));
    await show({ ...s, status });
    expect(screen.getByRole('status').textContent).toBe(t('sop.comparing'));
    await act(async () => void (await vi.advanceTimersByTimeAsync(POLL_MS)));
    expect(screen.getByText(t('sop.comparing'))).toBeTruthy();
    await act(async () => void (await vi.advanceTimersByTimeAsync(POLL_MS)));
    await act(async () => void (await vi.advanceTimersByTimeAsync(10)));
    expect(calls.filter((c) => c === 'get')).toHaveLength(2);
    expect(screen.getByText(t('sop.list.title'))).toBeTruthy();
    const done = mappedStatus('llm');
    // The finish is announced in the polite live region (M3-09: live regions for progress).
    expect(document.querySelector('[aria-live="polite"]')?.textContent).toBe(t('sop.live.mapped', { count: done.ok && done.state !== 'none' ? done.sentences : 0 }));
  });

  it('loading (mapping in progress) is accessible', async () => {
    const { container } = await show({ ...sopApi([{ ...EMPTY, state: 'mapping', rev: 1 }]).s, status: never });
    expect(screen.getByRole('status').textContent).toBe(t('sop.comparing'));
    await expectAccessible(container);
  });

  it('error: loading fails → an error block with Try again', async () => {
    const { s } = sopApi([new Error('down'), EMPTY]);
    const { container } = await show(s);
    expect(screen.getByRole('alert').textContent).toContain(t('sop.error.load.title'));
    await expectAccessible(container);
    fireEvent.click(screen.getByRole('button', { name: t('common.retry') }));
    await flush();
    expect(screen.getByText(t('sop.empty.title'))).toBeTruthy();
  });

  it('error: mapping failed → "match by hand instead"; LLM off or capped → a neutral banner that manual matching still works', async () => {
    const fallback = fallbackView();
    const failed = sopApi([fallback], { status: mappedStatus('fallback', 'llm_error') });
    const { container } = await show(failed.s);
    await flush();
    expect(screen.getByRole('heading', { name: t('sop.error.mapping.title') })).toBeTruthy();
    expect(screen.getByText(t('sop.error.mapping.body'))).toBeTruthy();
    // No contradictions: no "suggested matches waiting", rows read "not matched yet", and only Change is offered.
    expect(screen.queryByText(t('sop.gap.pending', { count: 5 }))).toBeNull();
    expect(screen.getAllByText(t('sop.match.unmatched'))).toHaveLength(5);
    expect(screen.queryAllByRole('button', { name: /Not a match/ })).toHaveLength(0);
    expect(screen.queryAllByRole('button', { name: /Confirm match/ })).toHaveLength(0);
    await expectAccessible(container);
    cleanup();
    for (const reason of ['kill_switch', 'cap_reached']) {
      const r = await show(sopApi([fallback], { status: mappedStatus('fallback', reason) }).s);
      await flush();
      expect(screen.getByRole('heading', { name: t('sop.banner.llmOff.title') })).toBeTruthy();
      expect(screen.getByText(t(reason === 'cap_reached' ? 'sop.banner.cap' : 'sop.banner.paused'))).toBeTruthy();
      expect(screen.queryAllByRole('button', { name: /Not a match/ })).toHaveLength(0);
      expect(screen.getAllByRole('button', { name: /Change the match/ })).toHaveLength(5);
      await expectAccessible(r.container);
      cleanup();
    }
  });
});

describe('populated, from the recorded M3-01 sample mapping', () => {
  it('the summary shows exactly 2 practised-not-written, 1 written-never-practised with "0 of 31", and 0 couldn\'t match', async () => {
    const { container } = await show(sopApi([recordedView(true)]).s);
    const group = (id: string) => container.querySelector(`#${id}`)?.closest('section') as HTMLElement;
    expect(within(group('sop-gap-practised')).getAllByRole('listitem').map((li) => li.textContent)).toEqual([expect.stringContaining('Check order and amount') as string, expect.stringContaining('Legal check') as string]);
    const written = within(group('sop-gap-written')).getAllByRole('listitem');
    expect(written).toHaveLength(1);
    expect(written[0]?.textContent).toContain('A finance manager signs off every refund under 100 before it is paid.');
    expect(written[0]?.textContent).toContain(t('sop.match.count', { k: 0, n: 31 }));
    expect(written[0]?.textContent).toContain('Finance approval when Amount < 100');
    expect(within(group('sop-gap-unmatched')).getByText(t('sop.gap.none'))).toBeTruthy();
    // No middle-dot meta strings (design README §2): the Jira status sits on its own line.
    const jira = container.querySelectorAll('.sop-match-jira');
    expect(jira.length).toBeGreaterThan(0);
    expect([...container.querySelectorAll('.sop-match, .sop-counter')].filter((el) => el.textContent?.includes('·'))).toEqual([]);
    await expectAccessible(container);
  });

  it('per-row Confirm, Not a match and Change, one sentence per call; focus returns to the row; no bulk control exists', async () => {
    const pending = recordedView(false);
    const afterConfirm: SopView = { ...pending, sentences: pending.sentences.map((s) => (s.idx === 0 ? { ...s, decision: 'confirm', mapping: s.proposal } : s)) };
    const { s, decisions } = sopApi([pending, afterConfirm, afterConfirm, afterConfirm]);
    const { container } = await show(s);
    expect(screen.getAllByRole('button', { name: /Confirm match for sentence/ })).toHaveLength(5);
    // Before any decision the gaps are not shown as findings: a prompt to decide instead.
    expect(screen.getByText(t('sop.gaps.notYet'))).toBeTruthy();
    expect(container.querySelector('#sop-gap-practised')).toBeNull();
    expect(screen.queryByRole('button', { name: /all/i })).toBeNull();
    expect(Object.keys(s)).not.toContain('decideAll');
    fireEvent.click(screen.getByRole('button', { name: t('sop.match.confirmAria', { n: 1 }) }));
    await flush();
    expect(decisions).toEqual([{ sentence: 0, d: { action: 'confirm' } }]);
    expect(document.activeElement).toBe(container.querySelectorAll('.sop-row')[0]);
    fireEvent.click(screen.getByRole('button', { name: t('sop.match.rejectAria', { n: 2 }) }));
    await flush();
    expect(decisions[1]).toEqual({ sentence: 1, d: { action: 'reject' } });
    fireEvent.click(screen.getByRole('button', { name: t('sop.match.changeAria', { n: 3 }) }));
    expect(screen.getByRole('group', { name: t('sop.picker.title', { n: 3 }) })).toBeTruthy();
    await expectAccessible(container);
    fireEvent.change(screen.getByLabelText(t('sop.picker.kind')), { target: { value: 'activity' } });
    fireEvent.change(screen.getByLabelText(t('sop.picker.activity')), { target: { value: 'status:10413' } });
    fireEvent.change(screen.getByLabelText(t('sop.picker.field')), { target: { value: 'customfield_10931' } });
    fireEvent.change(screen.getByLabelText(t('sop.picker.op')), { target: { value: 'lt' } });
    fireEvent.change(screen.getByLabelText(t('sop.picker.value')), { target: { value: 'abc' } });
    fireEvent.click(screen.getByRole('button', { name: t('sop.picker.save') }));
    expect(screen.getByRole('alert').textContent).toBe(t('sop.picker.valueNumber'));
    fireEvent.change(screen.getByLabelText(t('sop.picker.value')), { target: { value: '100' } });
    fireEvent.click(screen.getByRole('button', { name: t('sop.picker.save') }));
    await flush();
    expect(decisions[2]).toEqual({ sentence: 2, d: { action: 'manual', mapping: { kind: 'activity', activityId: 'status:10413', when: { fieldId: 'customfield_10931', op: 'lt', value: 100 } } } });
  });

  it('while suggested matches are undecided, the summary is marked provisional and the tab shows no count (BL-01 7883510337)', async () => {
    // One confirmed, four still pending: the server counts over confirmed matches only, so these numbers can still change.
    const pending = recordedView(false);
    const partial: SopView = { ...pending, sentences: pending.sentences.map((x) => (x.idx === 0 ? { ...x, decision: 'confirm', mapping: x.proposal } : x)) };
    const counts: (number | null)[] = [];
    const { container } = render(<SopPanel api={api} sop={sopApi([partial]).s} procedureId="proc-1" runId="run-1" isSample onGapCount={(c) => void counts.push(c)} />);
    await flush();
    expect(screen.getByText(t('sop.gap.pending', { count: 5 })).textContent).toMatch(/provisional/);
    const practised = container.querySelector('#sop-gap-practised') as HTMLElement;
    expect(practised.textContent).toContain(t('sop.gap.countProvisional', { count: partial.gaps?.practisedNotWritten.length ?? -1 }));
    expect(counts.at(-1)).toBeNull();
    await expectAccessible(container);
    cleanup();
    // Settled: every match decided, plain counts, and the tab count appears.
    const settled: (number | null)[] = [];
    const r = render(<SopPanel api={api} sop={sopApi([recordedView(true)]).s} procedureId="proc-1" runId="run-1" isSample onGapCount={(c) => void settled.push(c)} />);
    await flush();
    expect(r.container.textContent).not.toMatch(/so far|provisional/);
    expect(settled.at(-1)).toBe(3);
  });

  it('read-only for others: no decision buttons and no paste box', async () => {
    await show(sopApi([{ ...recordedView(true), canDecide: false }]).s);
    expect(screen.queryByRole('button', { name: /Confirm match/ })).toBeNull();
    expect(screen.getAllByText(t('sop.readOnly')).length).toBeGreaterThan(0);
  });
});

describe('untrusted text and files', () => {
  it('HTML and markdown in a sentence render as literal text, never as markup', async () => {
    const v = recordedView(false);
    const evil = '<img src=x onerror=alert(1)> and [click me](https://evil.example) **bold**';
    const { container } = await show(sopApi([{ ...v, sentences: v.sentences.map((s) => (s.idx === 0 ? { ...s, text: evil } : s)) }]).s);
    expect(container.querySelector('img')).toBeNull();
    expect(container.querySelector('a[href*="evil"]')).toBeNull();
    expect(container.querySelector('strong')).toBeNull();
    expect(screen.getByText(evil)).toBeTruthy();
  });

  it('a file over 100 KB, or not .md/.txt, is refused inline and never read or sent; a .txt fills the box', async () => {
    const { s, calls } = sopApi([EMPTY]);
    await show(s);
    const input = screen.getByLabelText<HTMLInputElement>(t('sop.file.label'));
    const read = vi.spyOn(FileReader.prototype, 'readAsText');
    fireEvent.change(input, { target: { files: [new File(['x'.repeat(FILE_MAX_BYTES + 1)], 'big.txt', { type: 'text/plain' })] } });
    expect(screen.getByRole('alert').textContent).toBe(t('sop.file.tooBig'));
    fireEvent.change(input, { target: { files: [new File(['%PDF'], 'sop.pdf', { type: 'application/pdf' })] } });
    expect(screen.getByRole('alert').textContent).toBe(t('sop.file.badType'));
    expect(read).not.toHaveBeenCalled();
    fireEvent.change(input, { target: { files: [new File(['Log the request.\nPay it.'], 'sop.md', { type: 'text/markdown' })] } });
    // FileReader finishes on its own schedule (slower under load): wait for the box to fill, not a fixed 20 ms.
    await waitFor(() => expect(screen.getByLabelText<HTMLTextAreaElement>(t('sop.paste.label')).value).toBe('Log the request.\nPay it.'));
    expect(calls.filter((c) => c.startsWith('save'))).toEqual([]);
    read.mockRestore();
  });
});
