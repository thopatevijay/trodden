import { beforeEach, describe, expect, it, vi } from 'vitest';
import { forgeTransport } from '../../adapters/jira/http';
import { fixture, replay, TRODJR, TRODJR_PROJECT, TRODJR_TASK, type Recorded } from '../../adapters/jira/replay';
import { LEASE_KEY } from '../../adapters/kvs/lease';
import { memoryLeaseStore, recordingQueue } from '../../adapters/sql/pipeline.fakes';
import { memoryRunStore } from '../../adapters/sql/runs.fake';
import { buildDraft } from '../../domain/discovery/draft';
import type { FieldId, ProcedureId, RunId } from '../../domain/ids';
import { collectCases, collectRun } from './discovery-collect';
import type { KeyValueStore } from '../../adapters/kvs/store';
import { COLLECT_QUEUE, LABEL_QUEUE, projectTeamField, teamFieldSources, type RunResultV2 } from './pipeline';

/** `@forge/api` stubbed to answer `requestJira` from M0-03's recordings, by path. */
const recordings = vi.hoisted(() => {
  function answer(path: string): unknown {
    throw new Error(`no recording for ${path}`);
  }
  return { answer };
});
vi.mock('@forge/api', () => ({
  default: {
    asApp: () => ({ requestJira: (path: string) => Promise.resolve(recordings.answer(path)) }),
    asUser: () => ({ requestJira: (path: string) => Promise.resolve(recordings.answer(path)) }),
  },
  assumeTrustedRoute: (p: string) => p,
}));
vi.mock('@forge/kvs', () => ({ kvs: {} }));
vi.mock('@forge/events', () => ({ Queue: class {} }));
vi.mock('@forge/sql', () => ({ sql: {}, migrationRunner: {} }));

const FIELDS = (r: { path: string }) => (r.path === '/rest/api/3/field' ? 'P8-fields.json' : null);
const asResponse = (rec: Recorded) => ({ status: rec.status, headers: { get: (n: string) => rec.headers?.[n.toLowerCase()] ?? null }, json: () => Promise.resolve(rec.body) });

beforeEach(() => {
  recordings.answer = (path) => {
    if (path === '/rest/api/3/field') return asResponse(fixture('P8-fields.json'));
    if (path === '/rest/api/3/search/jql') return asResponse(fixture('P1-search-max100.json'));
    if (path === '/rest/api/3/changelog/bulkfetch') return asResponse(fixture('P2-bulkfetch-status-default.json'));
    throw new Error(`no recording for ${path}`);
  };
});

async function queuedRun() {
  const store = memoryRunStore();
  const procedureId = await store.ensureProcedure(TRODJR_PROJECT, TRODJR_TASK, 'acc-01', 1);
  await store.insertRun({ id: 'run-1', procedureId, startedBy: 'acc-01', at: 1 });
  await store.claimActive(procedureId, 'run-1', 1);
  return { store, procedureId };
}

function setup(jira = forgeTransport('app')) {
  const queue = recordingQueue();
  const lease = { store: memoryLeaseStore(), now: () => 1_000 };
  return { queue, lease, deps: (store: ReturnType<typeof memoryRunStore>) => ({ store, jira, lease, enqueue: queue.enqueue, now: () => 1_000, random: () => 0, log: () => undefined }) };
}

describe('discovery-collect: the team field (ADR-0031)', () => {
  const TEAM = 'customfield_77777' as FieldId;

  it('reads the team field in the same search and bulkfetch, and keeps it out of the attributes', async () => {
    const jira = replay(...TRODJR, FIELDS);
    const log = await collectCases({ projectId: TRODJR_PROJECT, issueTypeId: TRODJR_TASK }, jira, TEAM);
    expect(jira.calls).toHaveLength(3);
    expect((jira.calls.find((c) => c.path === '/rest/api/3/search/jql')?.body as { fields: string[] }).fields).toContain(TEAM);
    expect(jira.calls.find((c) => c.path === '/rest/api/3/changelog/bulkfetch')?.body).toMatchObject({ fieldIds: ['status', TEAM] });
    expect(log.every((c) => !(TEAM in c.attributes))).toBe(true);
  });

  it('asks the deps for the project\'s team field; a failed lookup means no team, never a failed run', async () => {
    const { store } = await queuedRun();
    const { deps } = setup();
    const lines: Record<string, unknown>[] = [];
    const asked: string[] = [];
    const failing = { ...deps(store), log: (l: Record<string, unknown>) => void lines.push(l), teamField: (p: string) => (asked.push(p), Promise.reject(new Error('sql down'))) };
    expect(await collectRun('run-1', failing)).toBe('collected');
    expect(asked).toEqual([TRODJR_PROJECT]);
    expect(lines).toContainEqual(expect.objectContaining({ event: 'collect', outcome: 'team_field_failed' }));
  });
});

describe('discovery-collect: the project team-field setting (ADR-0033)', () => {
  // TRODJR (10214) is a real, non-sample project. Its recorded wide changelog carries the "TRODJR Team"
  // single select (customfield_10888, P8-fields.json) beside status; every change's author is the app.
  const TEAM = 'customfield_10888';
  const wide = () => {
    recordings.answer = (path) => {
      if (path === '/rest/api/3/field') return asResponse(fixture('P8-fields.json'));
      if (path === '/rest/api/3/search/jql') return asResponse(fixture('P1-search-max100.json'));
      if (path === '/rest/api/3/changelog/bulkfetch') return asResponse(fixture('P2-bulkfetch-wide-default.json'));
      throw new Error(`no recording for ${path}`);
    };
  };
  const kvsWith = (value?: unknown): KeyValueStore => ({ get: <T>(k: string) => Promise.resolve((k === `settings:project:${TRODJR_PROJECT}:teamField` ? value : undefined) as T | undefined), set: () => Promise.resolve() });
  const notSample = () => Promise.resolve(null);
  async function draftWith(value?: unknown) {
    wide();
    const { store } = await queuedRun();
    const teamField = (p: string) => projectTeamField(p, teamFieldSources(kvsWith(value), notSample));
    expect(await collectRun('run-1', { ...setup().deps(store), teamField })).toBe('collected');
    const result = JSON.parse((await store.getResult('run-1')) ?? '{}') as RunResultV2;
    if (result.kind !== 'draft') throw new Error(result.kind);
    return result.draft;
  }

  it('a non-sample project with the setting set: steps carry teams (option IDs) from that field', async () => {
    const draft = await draftWith({ fieldId: TEAM });
    const teams = draft.steps.map((s) => s.team);
    expect(teams.some((t) => t !== null)).toBe(true);
    for (const t of teams) if (t !== null) expect(t).toMatch(/^\d+$/);
    expect(JSON.stringify(draft)).not.toContain('712020:');
  });

  it('unset: every step has no team ("Team not recorded"), as before', async () => {
    const draft = await draftWith(undefined);
    expect(draft.steps.every((s) => s.team === null)).toBe(true);
    expect((await draftWith({ fieldId: null })).steps.every((s) => s.team === null)).toBe(true);
  });

  it('only the team annotation changes: steps, branches and counts are identical (ADR-0008)', async () => {
    const strip = (d: Awaited<ReturnType<typeof draftWith>>) => JSON.parse(JSON.stringify(d, (k: string, v: unknown) => (k === 'team' ? null : v))) as unknown;
    expect(strip(await draftWith({ fieldId: TEAM }))).toEqual(strip(await draftWith(undefined)));
  });

  it('the setting wins over the sample default; the sample default applies when unset; an unparseable project ID means none', async () => {
    const sample = () => Promise.resolve('customfield_10885' as FieldId);
    expect(await projectTeamField('10300', teamFieldSources(kvsWith(), sample))).toBe('customfield_10885');
    const set: KeyValueStore = { get: <T>() => Promise.resolve({ fieldId: TEAM } as T), set: () => Promise.resolve() };
    expect(await projectTeamField('10300', teamFieldSources(set, sample))).toBe(TEAM);
    expect(await projectTeamField('not-a-project', teamFieldSources(set, sample))).toBeNull();
  });
});

describe('discovery-collect on recorded fixtures', () => {
  it('writes a run_result whose draft is deep-equal to buildDraft() on the same log', async () => {
    const { store, procedureId } = await queuedRun();
    const { deps } = setup();
    expect(await collectRun('run-1', deps(store))).toBe('collected');
    const result = JSON.parse((await store.getResult('run-1')) ?? '{}') as RunResultV2;
    const log = await collectCases({ projectId: TRODJR_PROJECT, issueTypeId: TRODJR_TASK }, replay(...TRODJR, FIELDS));
    expect(result.kind).toBe('draft');
    if (result.kind !== 'draft') return;
    expect(result.draft).toEqual(buildDraft(log, { runId: 'run-1' as RunId, procedureId: procedureId as ProcedureId }));
    expect(result.cases).toBe(60);
    expect(await store.getRun('run-1')).toMatchObject({ state: 'mining', step: 'collected', casesN: 60 });
    expect(store.steps.get('run-1:collect')).toMatchObject({ attempts: 1, outcome: 'collected', jiraCalls: 3, casesN: 60 });
    // M2-07: the resolution-date range goes to run_range, never into run_result.
    const times = log.map((c) => c.resolvedAt);
    expect(store.ranges.get('run-1')).toEqual({ from: Math.min(...times), to: Math.max(...times) });
  });

  it('writes one jira_call points line per Jira call under the runId (M3-11)', async () => {
    const { store } = await queuedRun();
    const logs: Record<string, unknown>[] = [];
    await collectRun('run-1', { ...setup().deps(store), log: (l: Record<string, unknown>) => void logs.push(l) });
    const calls = logs.filter((l) => l.event === 'jira_call');
    expect(calls.map((l) => [l.runId, l.flow, l.endpoint, l.objects, l.points, l.pointsAuthors])).toEqual([
      ['run-1', 'discovery', 'fields', expect.any(Number), expect.any(Number), expect.any(Number)],
      ['run-1', 'discovery', 'search', 60, 61, 61],
      ['run-1', 'discovery', 'changelog_bulk', 342, 343, 1027],
    ]);
    expect(logs.find((l) => l.event === 'collect')).toMatchObject({ jiraCalls: 3, cases: 60 });
  });

  it('writes no raw events: the run_result has no per-event array', async () => {
    const { store } = await queuedRun();
    await collectRun('run-1', setup().deps(store));
    const json = (await store.getResult('run-1')) ?? '';
    const keys = new Set<string>();
    JSON.parse(json, (k: string, v: unknown) => (keys.add(k), v));
    expect(keys.has('events')).toBe(false);
    expect(keys.has('changes')).toBe(false);
    expect(json).not.toMatch(/"at":\d/);
  });

  it('delivering the collect event twice writes one run_result and pushes one label event', async () => {
    const { store } = await queuedRun();
    const { queue, deps } = setup();
    expect(await collectRun('run-1', deps(store))).toBe('collected');
    expect(await collectRun('run-1', deps(store))).toBe('noop');
    expect(store.writes.filter((w) => w === 'run_result')).toHaveLength(1);
    expect(store.writes.filter((w) => w === 'run_range')).toHaveLength(1);
    expect(queue.pushed).toEqual([{ queue: LABEL_QUEUE, body: { runId: 'run-1' } }]);
    for (const p of queue.pushed) expect(Object.keys(p.body)).toEqual(['runId']);
  });
});

describe('429 handling (recorded rate-limit header shape; no 429 body was recorded)', () => {
  const p9 = fixture('P9-burst-120.json');
  const rateLimited: Recorded = { status: 429, body: {}, headers: { ...(p9.headers ?? {}), 'x-ratelimit-remaining': '0', 'retry-after': '42' } };

  it('requeues with a delay ≥ Retry-After, and the fifth 429 fails the run with JIRA_RATE_LIMITED and no run_active', async () => {
    const { store } = await queuedRun();
    const { queue, deps } = setup(replay(() => rateLimited));
    for (let i = 1; i <= 4; i++) {
      expect(await collectRun('run-1', deps(store))).toBe('requeued');
      const last = queue.pushed[queue.pushed.length - 1];
      expect(last?.queue).toBe(COLLECT_QUEUE);
      expect(last?.delayInSeconds).toBeGreaterThanOrEqual(42);
      expect(Object.keys(last?.body ?? {})).toEqual(['runId']);
    }
    expect(await store.getRun('run-1')).toMatchObject({ state: 'collecting', errorCode: null });
    expect(await collectRun('run-1', deps(store))).toBe('failed');
    expect(await store.getRun('run-1')).toMatchObject({ state: 'failed', errorCode: 'JIRA_RATE_LIMITED' });
    expect(store.active.size).toBe(0);
    expect(store.steps.get('run-1:collect')?.attempts).toBe(5);
    expect(queue.pushed).toHaveLength(4);
  });

  it('a 5xx that outlasts the retries fails the run with JIRA_ERROR and releases the lock and lease', async () => {
    const { store } = await queuedRun();
    const { lease, deps } = setup(replay(() => ({ status: 503, body: {} })));
    const d = { ...deps(store), jira: replay(() => ({ status: 503, body: {} })) };
    vi.useFakeTimers();
    const pending = collectRun('run-1', d);
    await vi.runAllTimersAsync();
    expect(await pending).toBe('failed');
    vi.useRealTimers();
    expect(await store.getRun('run-1')).toMatchObject({ state: 'failed', errorCode: 'JIRA_ERROR' });
    expect(store.active.size).toBe(0);
    expect(lease.store.data.has(LEASE_KEY)).toBe(false);
  });
});

describe('lease', () => {
  it('a held lease makes a second run requeue, not fail', async () => {
    const { store } = await queuedRun();
    const { queue, lease, deps } = setup();
    lease.store.data.set(LEASE_KEY, { owner: 'other-run', expiresAt: 10_000_000 });
    expect(await collectRun('run-1', deps(store))).toBe('requeued');
    expect(await store.getRun('run-1')).toMatchObject({ state: 'queued', errorCode: null });
    expect(queue.pushed).toEqual([{ queue: COLLECT_QUEUE, body: { runId: 'run-1' }, delayInSeconds: 30 }]);
    expect(lease.store.data.get(LEASE_KEY)?.owner).toBe('other-run');
  });

  it('an expired lease is taken over and the run proceeds; the lease is released after', async () => {
    const { store } = await queuedRun();
    const { lease, deps } = setup();
    lease.store.data.set(LEASE_KEY, { owner: 'dead-run', expiresAt: 500 });
    expect(await collectRun('run-1', deps(store))).toBe('collected');
    expect(lease.store.data.has(LEASE_KEY)).toBe(false);
  });
});

describe('refusals', () => {
  it('a work type with no resolved items ends NOT_ENOUGH_SIGNAL with its counts kept, and no run_active', async () => {
    const { store } = await queuedRun();
    recordings.answer = (path) =>
      path === '/rest/api/3/field' ? asResponse(fixture('P8-fields.json')) : asResponse({ status: 200, body: { issues: [], isLast: true } });
    expect(await collectRun('run-1', setup().deps(store))).toBe('refused');
    expect(await store.getRun('run-1')).toMatchObject({ state: 'failed', errorCode: 'NOT_ENOUGH_SIGNAL' });
    expect(JSON.parse((await store.getResult('run-1')) ?? '{}')).toMatchObject({ version: 2, kind: 'not-enough-signal', cases: 0, refusal: { cases: 0, needCases: 30 } });
    expect(store.active.size).toBe(0);
  });
});
