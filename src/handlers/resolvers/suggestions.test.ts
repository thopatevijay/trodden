import { describe, expect, it, vi } from 'vitest';

vi.mock('@forge/api', () => ({ default: {}, assumeTrustedRoute: (p: string) => p }));
vi.mock('@forge/events', () => ({ Queue: class {} }));
vi.mock('@forge/kvs', () => ({ kvs: {}, Filter: class {}, FilterConditions: {} }));
vi.mock('@forge/sql', () => ({ sql: {}, migrationRunner: {} }));
vi.mock('@forge/llm', () => ({ chat: vi.fn() }));

const { decide, list, setting } = await import('./suggestions');
const { RESOLVERS } = await import('./index');
const { GUARD, NOT_FOUND } = await import('../guard');
const { suggestRun } = await import('../consumers/discovery/suggest');
const { setSuggestFromComments } = await import('../../adapters/kvs/store');
const { drafted, fakeJira, harnessAnswering, suggestDeps, keyOf, ADMIN, OTHER, OWNER, PROJECT, RUN } = await import('../consumers/discovery/suggest.testkit');
type SuggestionsDeps = import('./suggestions').SuggestionsDeps;
type SuggestionsView = import('./suggestions').SuggestionsView;
type FetchedComment = import('../../domain/suggestions').FetchedComment;
type AccountId = import('../../domain/ids').AccountId;
type ProjectId = import('../../domain/ids').ProjectId;

const HTML = '<img src=x onerror=alert(1)> checked the refund history first';
const COMMENTS: FetchedComment[] = [
  { issueId: '70003', commentId: '91001', text: "Checked the account's refund history before sending it to Finance for approval." },
  { issueId: '70004', commentId: '91002', text: 'Refund history checked on the customer account, nothing unusual there.' },
  { issueId: '70020', commentId: '91003', text: HTML },
  { issueId: '70021', commentId: '91004', text: 'x'.repeat(600) },
];
const ARGS = {
  suggestions: [
    { label: 'Look up past refunds on the account', afterStepKey: 'status:10402', sources: [{ issueId: '70003', commentId: '91001', start: 0, end: 52 }, { issueId: '70004', commentId: '91002', start: 0, end: 22 }] },
    { label: 'Review the note before issuing', afterStepKey: 'status:10403', sources: [{ issueId: '70020', commentId: '91003', start: 0, end: HTML.length }] },
    { label: 'Long comment reviewed', afterStepKey: 'status:10405', sources: [{ issueId: '70021', commentId: '91004', start: 100, end: 380 }] },
  ],
};

/** A drafted run whose suggest step ran with the setting on, and resolver deps over it. */
async function setup(opts: { on?: boolean; hidden?: ReadonlySet<string> } = {}) {
  const base = await drafted();
  await setSuggestFromComments(base.procedureId, true, base.kvs);
  await suggestRun(RUN, suggestDeps(base, fakeJira(COMMENTS), harnessAnswering({ args: ARGS }), true));
  if (opts.on === false) await setSuggestFromComments(base.procedureId, false, base.kvs);
  let viewer: string = ADMIN;
  let id = 0;
  let t = 50_000;
  const pushed: string[] = [];
  const userJira = fakeJira(COMMENTS, opts.hidden === undefined ? {} : { hidden: opts.hidden });
  const deps: SuggestionsDeps = {
    store: base.store,
    client: base.client,
    perms: () => ({ canBrowse: (ids) => Promise.resolve(new Set(ids)), isProjectAdmin: () => Promise.resolve(viewer === ADMIN), isSiteAdmin: () => Promise.resolve(false) }),
    userJira,
    kvs: base.kvs,
    enqueue: (runId) => Promise.resolve(void pushed.push(runId)),
    audit: { driver: base.sql.driver },
    now: () => (t += 2_000),
    newId: () => `d-${++id}`,
  };
  const as = (who: AccountId) => {
    viewer = who;
    return { accountId: who, projectId: PROJECT as ProjectId };
  };
  return { ...base, deps, as, pushed, userJira };
}

const req = (payload: Record<string, unknown>) => ({ payload, context: {} }) as never;
const view = (v: unknown): SuggestionsView => {
  if (typeof v !== 'object' || v === null || !('items' in v)) throw new Error(`not a view: ${JSON.stringify(v)}`);
  return v as SuggestionsView;
};
const decisions = (s: Awaited<ReturnType<typeof setup>>) => s.sql.all<{ item_idx: number; action: string; quote: string | null; sources_json: string | null; role: string }>('SELECT item_idx, action, quote, sources_json, role FROM suggestion_decision ORDER BY created_at');

describe('suggestions.list (M3-08)', () => {
  it('resolves each quote as the user at display time: the comment fetched by ID, the offsets sliced', async () => {
    const s = await setup();
    const v = view(await list(req({ runId: RUN }), s.as(OTHER), s.deps));
    expect(v).toMatchObject({ on: true, state: 'ready', sampled: 50, canDecide: false });
    expect(v.items.map((i) => [i.label, i.afterStep, i.k, i.decision])).toEqual([
      ['Look up past refunds on the account', 'Check order and amount', 2, 'pending'],
      ['Review the note before issuing', 'Finance approval', 1, 'pending'],
      ['Long comment reviewed', 'Issue refund', 1, 'pending'],
    ]);
    expect(v.items[0]?.quote).toBe(COMMENTS[0]?.text.slice(0, 52));
    expect(v.items[0]?.sources).toEqual([{ issueId: '70003', issueKey: keyOf('70003') }, { issueId: '70004', issueKey: keyOf('70004') }]);
    expect(s.userJira.paths).toContain('/rest/api/3/issue/70003/comment/91001');
    expect(v.items[2]?.quote).toHaveLength(280);
  });

  it('a source the user cannot see is "not found" for that source; the quote comes from one they can see', async () => {
    const s = await setup({ hidden: new Set(['70003', '70020']) });
    const v = view(await list(req({ runId: RUN }), s.as(OTHER), s.deps));
    expect(v.items[0]?.sources).toEqual([{ issueId: '70003', issueKey: null }, { issueId: '70004', issueKey: keyOf('70004') }]);
    expect(v.items[0]?.quote).toBe('Refund history checked');
    expect(v.items[1]?.quote).toBeNull();
    expect(s.userJira.paths).not.toContain('/rest/api/3/issue/70003/comment/91001');
  });

  it('states: off (nothing read), pending (step not run yet), unavailable (LLM fallback)', async () => {
    const off = await setup({ on: false });
    expect(view(await list(req({ runId: RUN }), off.as(OWNER), off.deps))).toMatchObject({ on: false, state: 'off', items: [], canDecide: true });
    expect(off.userJira.paths).toEqual([]);

    const fresh = await drafted();
    await setSuggestFromComments(fresh.procedureId, true, fresh.kvs);
    const deps = { ...(await setup()).deps, store: fresh.store, client: fresh.client, kvs: fresh.kvs };
    expect(view(await list(req({ runId: RUN }), { accountId: OWNER, projectId: PROJECT as ProjectId }, deps))).toMatchObject({ state: 'pending', items: [] });

    await suggestRun(RUN, suggestDeps(fresh, fakeJira(COMMENTS), harnessAnswering({ args: ARGS }, { kill: true }), true));
    expect(view(await list(req({ runId: RUN }), { accountId: OWNER, projectId: PROJECT as ProjectId }, deps))).toMatchObject({ state: 'unavailable', reason: 'kill_switch', items: [] });
  });

  it('a run outside the context project, or an unknown run, is not found', async () => {
    const s = await setup();
    expect(await list(req({ runId: RUN }), { accountId: OWNER, projectId: '10999' as ProjectId }, s.deps)).toEqual(NOT_FOUND);
    expect(await list(req({ runId: 'nope' }), s.as(OWNER), s.deps)).toEqual(NOT_FOUND);
    expect(await list(req({}), s.as(OWNER), s.deps)).toEqual(NOT_FOUND);
  });
});

describe('suggestions.decide (one item per call)', () => {
  it('accept stores a quote of at most 280 characters, read as the user, and the source IDs', async () => {
    const s = await setup();
    const v = view(await decide(req({ runId: RUN, idx: 2, action: 'accept' }), s.as(OWNER), s.deps));
    expect(v.items[2]?.decision).toBe('accepted');
    const [row] = decisions(s);
    expect(row?.action).toBe('accept');
    expect(row?.role).toBe('owner');
    expect(row?.quote).toHaveLength(280);
    expect(row?.quote).toBe('x'.repeat(280));
    expect(JSON.parse(row?.sources_json ?? 'null')).toEqual([{ issueId: '70021', commentId: '91004', start: 100, end: 380 }]);
    expect(s.sql.all<{ kind: string }>('SELECT kind FROM audit')).toEqual([{ kind: 'suggestion_decision' }]);
  });

  it('accept quotes the first source the decider can read', async () => {
    const s = await setup({ hidden: new Set(['70003']) });
    await decide(req({ runId: RUN, idx: 0, action: 'accept' }), s.as(ADMIN), s.deps);
    expect(decisions(s)[0]).toMatchObject({ action: 'accept', role: 'admin', quote: 'Refund history checked' });
  });

  it('accept with no source the decider can read is refused and stores nothing', async () => {
    const s = await setup({ hidden: new Set(['70020']) });
    expect(await decide(req({ runId: RUN, idx: 1, action: 'accept' }), s.as(OWNER), s.deps)).toEqual({ ok: false, error: 'bad_request', reason: 'source_not_found' });
    expect(decisions(s)).toEqual([]);
  });

  it('reject stores the decision only: no text, no sources', async () => {
    const s = await setup();
    const v = view(await decide(req({ runId: RUN, idx: 1, action: 'reject' }), s.as(OWNER), s.deps));
    expect(v.items[1]?.decision).toBe('rejected');
    expect(decisions(s)).toEqual([{ item_idx: 1, action: 'reject', quote: null, sources_json: null, role: 'owner' }]);
    const undone = view(await decide(req({ runId: RUN, idx: 1, action: 'undo' }), s.as(OWNER), s.deps));
    expect(undone.items[1]?.decision).toBe('pending');
    expect(decisions(s)[1]).toMatchObject({ action: 'undo', quote: null, sources_json: null });
  });

  it('non-owner non-admins are refused (not found) and nothing is stored', async () => {
    const s = await setup();
    for (const action of ['accept', 'reject', 'undo']) expect(await decide(req({ runId: RUN, idx: 0, action }), s.as(OTHER), s.deps)).toEqual(NOT_FOUND);
    expect(decisions(s)).toEqual([]);
  });

  it('there is no bulk decision: an array, an unknown item or action is a bad request', async () => {
    const s = await setup();
    expect(await decide(req({ runId: RUN, idx: [0, 1, 2], action: 'accept' }), s.as(OWNER), s.deps)).toMatchObject({ reason: 'bad_item' });
    expect(await decide(req({ runId: RUN, idx: 9, action: 'accept' }), s.as(OWNER), s.deps)).toMatchObject({ reason: 'bad_item' });
    expect(await decide(req({ runId: RUN, idx: 0, action: 'acceptAll' }), s.as(OWNER), s.deps)).toMatchObject({ reason: 'bad_action' });
    expect(decisions(s)).toEqual([]);
  });

  it('with the setting off, deciding is refused', async () => {
    const s = await setup({ on: false });
    expect(await decide(req({ runId: RUN, idx: 0, action: 'accept' }), s.as(OWNER), s.deps)).toMatchObject({ reason: 'not_ready' });
  });
});

describe('suggestions.setting', () => {
  it('anyone who can browse reads it; only the owner or a project admin changes it', async () => {
    const s = await setup({ on: false });
    expect(await setting(req({ runId: RUN }), s.as(OTHER), s.deps)).toEqual({ ok: true, on: false, canChange: false });
    expect(await setting(req({ runId: RUN, on: true }), s.as(OTHER), s.deps)).toEqual(NOT_FOUND);
    expect(await setting(req({ runId: RUN, on: 'yes' }), s.as(OWNER), s.deps)).toMatchObject({ reason: 'bad_setting' });
    expect(s.pushed).toEqual([]);
  });

  it('turning it on queues suggest for this drafted run (event carries only the runId); off queues nothing', async () => {
    const s = await setup({ on: false });
    expect(await setting(req({ runId: RUN, on: true }), s.as(OWNER), s.deps)).toEqual({ ok: true, on: true, canChange: true });
    expect(s.pushed).toEqual([RUN]);
    expect(await setting(req({ runId: RUN, on: false }), s.as(ADMIN), s.deps)).toEqual({ ok: true, on: false, canChange: true });
    expect(s.pushed).toEqual([RUN]);
  });
});

describe('registration', () => {
  it('registers the three resolvers, each guarded', () => {
    for (const key of ['suggestions.list', 'suggestions.decide', 'suggestions.setting']) {
      expect(RESOLVERS[key]).toBeDefined();
      expect((RESOLVERS[key] as unknown as Record<symbol, unknown>)[GUARD]).toBeDefined();
    }
  });
});
