import { describe, expect, it, vi } from 'vitest';

vi.mock('@forge/api', () => ({ default: {}, assumeTrustedRoute: (p: string) => p }));
vi.mock('@forge/events', () => ({ Queue: class {} }));
vi.mock('@forge/kvs', () => ({ kvs: {}, Filter: class {}, FilterConditions: {} }));
vi.mock('@forge/sql', () => ({ sql: {}, migrationRunner: {} }));
vi.mock('@forge/llm', () => ({ chat: vi.fn() }));

const { suggestRun, queueSuggest, runCases } = await import('./suggest');
const { labelRun } = await import('../discovery-label');
const { drafted, fakeJira, harnessAnswering, suggestDeps, RUN } = await import('./suggest.testkit');
const { MAX_RATE_LIMIT_REQUEUES } = await import('../pipeline');
type FetchedComment = import('../../../domain/suggestions').FetchedComment;

const COMMENTS: FetchedComment[] = [
  { issueId: '70003', commentId: '91001', text: "Checked the account's refund history before sending it to Finance for approval." },
  { issueId: '70004', commentId: '91002', text: 'Refund history checked on the customer account, nothing unusual there.' },
  { issueId: '70020', commentId: '91003', text: 'Called the customer back to confirm the bank reference before issuing.' },
];
const ARGS = {
  suggestions: [
    { label: 'Check the account refund history', afterStepKey: 'status:10402', sources: [{ issueId: '70003', commentId: '91001', start: 0, end: 52 }, { issueId: '70004', commentId: '91002', start: 0, end: 22 }] },
    { label: 'Confirm bank details with the customer', afterStepKey: 'status:10403', sources: [{ issueId: '70020', commentId: '91003', start: 0, end: 70 }] },
  ],
};

/** Every substring of more than 20 characters of every fixture comment. */
const windows = (texts: readonly string[]): string[] => texts.flatMap((t) => Array.from({ length: Math.max(0, t.length - 20) }, (_, i) => t.slice(i, i + 21)));

describe('suggest step (M3-08)', () => {
  it('setting off: no comment fetch (spy: zero calls), no LLM call, no suggestions stored', async () => {
    const base = await drafted();
    const jira = fakeJira(COMMENTS);
    const harness = harnessAnswering({ args: ARGS });
    const deps = suggestDeps(base, jira, harness, false);
    expect(await suggestRun(RUN, deps)).toBe('off');
    expect(deps.fetches).toEqual([]);
    expect(jira.paths.filter((p) => p.includes('/comment'))).toEqual([]);
    expect(harness.chats).toBe(0);
    expect(await deps.readSuggestions(RUN)).toBeNull();
    expect(base.sql.all('SELECT * FROM run_suggestion')).toEqual([]);
    const result = JSON.parse((await base.store.getResult(RUN)) ?? '{}') as Record<string, unknown>;
    expect(JSON.stringify(result)).not.toMatch(/suggest/i);
    // and label never queues it
    expect(await queueSuggest(RUN, base.procedureId, deps)).toBe(false);
    expect(deps.pushed).toEqual([]);
  });

  it('setting on: samples ≤ 50 cases, fetches as the app, stores IDs and offsets only', async () => {
    const base = await drafted();
    const jira = fakeJira(COMMENTS);
    const harness = harnessAnswering({ args: ARGS });
    const deps = suggestDeps(base, jira, harness, true);
    const before = await base.store.getResult(RUN);
    expect(await suggestRun(RUN, deps)).toBe('suggested');
    expect(deps.fetches).toHaveLength(1);
    expect(deps.fetches[0]?.length).toBe(50);
    expect(harness.chats).toBe(1);
    const stored = await deps.readSuggestions(RUN);
    expect(stored?.outcome).toBe('llm');
    expect(stored?.sampled).toBe(50);
    expect(stored?.suggestions).toEqual(ARGS.suggestions);
    // run_result untouched (byte for byte)
    expect(await base.store.getResult(RUN)).toBe(before);
    expect(base.store.steps.get(`${RUN}:suggest`)?.outcome).toBe('llm');
  });

  it('run_result and run_suggestion contain no comment text: no fixture substring longer than 20 characters', async () => {
    const base = await drafted();
    const deps = suggestDeps(base, fakeJira(COMMENTS), harnessAnswering({ args: ARGS }), true);
    await suggestRun(RUN, deps);
    const serialised = JSON.stringify({ result: await base.store.getResult(RUN), suggestion: base.sql.all('SELECT * FROM run_suggestion'), steps: [...base.store.steps.values()] });
    const subs = windows(COMMENTS.map((c) => c.text));
    expect(subs.length).toBeGreaterThan(100);
    for (const s of subs) expect(serialised.includes(s), s).toBe(false);
  });

  it('the comments reach the model only inside the data envelope; the system message is fixed', async () => {
    const base = await drafted();
    const harness = harnessAnswering({ args: ARGS });
    await suggestRun(RUN, suggestDeps(base, fakeJira(COMMENTS), harness, true));
    const prompt = harness.prompts[0] as { messages: { role: string; content: string }[] };
    const [system, user] = prompt.messages;
    expect(system?.content).not.toContain('refund history before');
    expect(user?.content.startsWith('<untrusted-data kind="comment-suggestions"')).toBe(true);
    expect(user?.content).toContain('refund history before');
  });

  it('is idempotent on the write-once row: a redelivered event is acked untouched', async () => {
    const base = await drafted();
    const harness = harnessAnswering({ args: ARGS });
    const deps = suggestDeps(base, fakeJira(COMMENTS), harness, true);
    await suggestRun(RUN, deps);
    expect(await suggestRun(RUN, deps)).toBe('noop');
    expect(harness.chats).toBe(1);
    expect(deps.fetches).toHaveLength(1);
  });

  it('a 429 requeues { runId } after Retry-After; past the requeue limit it stores a fallback, never fails the run', async () => {
    const base = await drafted();
    const deps = suggestDeps(base, fakeJira(COMMENTS, { rateLimitSec: 7 }), harnessAnswering({ args: ARGS }), true);
    for (let i = 0; i < MAX_RATE_LIMIT_REQUEUES; i++) expect(await suggestRun(RUN, deps)).toBe('requeued');
    expect(deps.pushed[0]).toEqual({ runId: RUN, delay: 8 });
    expect(await deps.readSuggestions(RUN)).toBeNull();
    expect(await suggestRun(RUN, deps)).toBe('fallback');
    expect((await deps.readSuggestions(RUN))?.outcome).toBe('fallback:jira_rate_limited');
    expect((await base.store.getRun(RUN))?.state).toBe('drafted');
  });

  it('the kill switch (harness fallback) stores no suggestions and keeps the draft', async () => {
    const base = await drafted();
    const harness = harnessAnswering({ args: ARGS }, { kill: true });
    expect(await suggestRun(RUN, suggestDeps(base, fakeJira(COMMENTS), harness, true))).toBe('fallback');
    expect(harness.chats).toBe(0);
    const stored = await readStored(base);
    expect(stored).toEqual({ outcome: 'fallback:kill_switch', suggestions: [] });
  });

  it('no comments on the sampled cases: stored as no_comments, no LLM call', async () => {
    const base = await drafted();
    const harness = harnessAnswering({ args: ARGS });
    expect(await suggestRun(RUN, suggestDeps(base, fakeJira([]), harness, true))).toBe('suggested');
    expect(harness.chats).toBe(0);
    expect((await readStored(base)).outcome).toBe('no_comments');
  });

  it('a run that is not drafted is left alone', async () => {
    const base = await drafted();
    await base.store.insertRun({ id: 'run-q', procedureId: base.procedureId, startedBy: 'x', at: 1 });
    const deps = suggestDeps(base, fakeJira(COMMENTS), harnessAnswering({ args: ARGS }), true);
    expect(await suggestRun('run-q', deps)).toBe('noop');
    expect(deps.fetches).toEqual([]);
  });

  it('runCases is every case of the run (the union of the steps’ evidence)', async () => {
    const base = await drafted();
    const r = JSON.parse((await base.store.getResult(RUN)) ?? '{}') as Parameters<typeof runCases>[0];
    expect(runCases(r)).toHaveLength(50);
  });

  it('label queues suggest once the run is drafted, only when the setting is on', async () => {
    for (const on of [true, false]) {
      const base = await drafted();
      await base.store.insertRun({ id: 'run-l', procedureId: base.procedureId, startedBy: 'x', at: 1 });
      await base.store.writeResult('run-l', (await base.store.getResult(RUN)) ?? '', 2);
      for (const [from, to] of [['queued', 'collecting'], ['collecting', 'mining']] as const) await base.store.transition('run-l', from, to, 3, to === 'mining' ? { step: 'collected' } : {});
      const deps = suggestDeps(base, fakeJira(COMMENTS), harnessAnswering({ args: ARGS }), on);
      const pipeline = { store: base.store, jira: fakeJira([]), enqueue: () => Promise.resolve(), log: () => undefined };
      expect(await labelRun('run-l', pipeline, undefined, (id, p) => queueSuggest(id, p, deps))).toBe('drafted');
      expect(deps.pushed).toEqual(on ? [{ runId: 'run-l' }] : []);
    }
  });

  it('a throwing afterDrafted hook never fails the draft', async () => {
    const base = await drafted();
    await base.store.insertRun({ id: 'run-l', procedureId: base.procedureId, startedBy: 'x', at: 1 });
    await base.store.writeResult('run-l', (await base.store.getResult(RUN)) ?? '', 2);
    for (const [from, to] of [['queued', 'collecting'], ['collecting', 'mining']] as const) await base.store.transition('run-l', from, to, 3, to === 'mining' ? { step: 'collected' } : {});
    const pipeline = { store: base.store, jira: fakeJira([]), enqueue: () => Promise.resolve(), log: () => undefined };
    expect(await labelRun('run-l', pipeline, undefined, () => Promise.reject(new Error('queue down')))).toBe('drafted');
  });
});

async function readStored(base: Awaited<ReturnType<typeof drafted>>): Promise<{ outcome: string; suggestions: unknown[] }> {
  const { readRunSuggestions } = await import('../../../adapters/sql/suggestions');
  const r = await readRunSuggestions(RUN, base.client);
  return { outcome: r?.outcome ?? '', suggestions: [...(r?.suggestions ?? [])] };
}
