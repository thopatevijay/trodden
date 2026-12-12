import { describe, expect, it, vi } from 'vitest';
import { replay, TRODJR, TRODJR_PROJECT } from '../../adapters/jira/replay';
import { memoryRunStore } from '../../adapters/sql/runs.fake';
import type { AccountId, ProjectId } from '../../domain/ids';
import { memoryLeaseStore } from '../../adapters/sql/pipeline.fakes';
import { collectRun } from '../consumers/discovery-collect';
import { labelRun } from '../consumers/discovery-label';
import type { DiscoveryEvent } from '../consumers/pipeline';
import { start as startDiscovery } from './discovery';
import { NOT_FOUND } from '../guard';
import { getRun, listWorkTypes, type PageDeps } from './projectPage';

vi.mock('@forge/api', () => ({ default: {}, assumeTrustedRoute: (p: string) => p }));
vi.mock('@forge/sql', () => ({ sql: {}, migrationRunner: {} }));
vi.mock('@forge/events', () => ({ Queue: class {} }));

const ctx = { accountId: 'acc-01' as AccountId, projectId: TRODJR_PROJECT as ProjectId };

function deps(overrides: Partial<PageDeps> = {}) {
  const sent: DiscoveryEvent[] = [];
  const store = memoryRunStore();
  let t = 1_000;
  const d: PageDeps = {
    store,
    userJira: replay(...TRODJR),
    appJira: replay(...TRODJR),
    canStart: () => Promise.resolve(true),
    enqueue: (p) => {
      sent.splice(sent.length, 0, p);
      return Promise.resolve();
    },
    migrated: () => Promise.resolve({ state: 'ready', applied: [] }),
    now: () => t++,
    ...overrides,
  };
  return { d, sent, store };
}

describe('discovery.start', () => {
  it('uses the context project, never a projectId in the payload, and queues only { runId }', async () => {
    const { d, sent, store } = deps();
    const res = await startDiscovery({ payload: { issueTypeId: '10002', projectId: '99999' } }, ctx, d);
    expect(res).toMatchObject({ state: 'started', existing: false });
    const run = [...store.runs.values()][0];
    expect(run).toMatchObject({ projectId: '10214', issueTypeId: '10002', state: 'queued' });
    expect(sent).toHaveLength(1);
    expect(Object.keys(sent[0] ?? {})).toEqual(['runId']);
    expect(sent[0]).toEqual({ runId: (res as { runId: string }).runId });
  });

  it('rejects an issueTypeId that is not in the project', async () => {
    const { d, sent } = deps();
    expect(await startDiscovery({ payload: { issueTypeId: '99999' } }, ctx, d)).toBe(NOT_FOUND);
    expect(await startDiscovery({ payload: { issueTypeId: 'Task' } }, ctx, d)).toBe(NOT_FOUND);
    expect(sent).toHaveLength(0);
  });

  it('a second call while a run is active returns the same runId and queues nothing', async () => {
    const { d, sent } = deps();
    const first = await startDiscovery({ payload: { issueTypeId: '10002' } }, ctx, d);
    const second = await startDiscovery({ payload: { issueTypeId: '10002' } }, ctx, d);
    expect(second).toEqual({ state: 'started', runId: (first as { runId: string }).runId, existing: true });
    expect(sent).toHaveLength(1);
  });

  it('answers setting_up while migrations are pending', async () => {
    const { d } = deps({ migrated: () => Promise.resolve({ state: 'pending' }) });
    expect(await startDiscovery({ payload: { issueTypeId: '10002' } }, ctx, d)).toEqual({ state: 'setting_up' });
  });
});

describe('listWorkTypes', () => {
  it('lists the project’s work types with their latest run, and setting_up while pending', async () => {
    const { d } = deps();
    await startDiscovery({ payload: { issueTypeId: '10002' } }, ctx, d);
    const res = await listWorkTypes(ctx, d);
    expect(res).toMatchObject({ state: 'ready', canStart: true });
    const task = (res as unknown as { workTypes: { id: string; run: unknown }[] }).workTypes.find((w) => w.id === '10002');
    expect(task?.run).toMatchObject({ state: 'queued' });
    expect(await listWorkTypes(ctx, deps({ migrated: () => Promise.resolve({ state: 'pending' }) }).d)).toEqual({ state: 'setting_up' });
  });
});

describe('getRun', () => {
  it('returns not_found for a run of another project than the context’s', async () => {
    const { d } = deps();
    const started = (await startDiscovery({ payload: { issueTypeId: '10002' } }, ctx, d)) as { runId: string };
    expect(await getRun({ payload: { runId: started.runId } }, { ...ctx, projectId: '10016' as ProjectId }, d)).toBe(NOT_FOUND);
    expect(await getRun({ payload: { runId: 'missing' } }, ctx, d)).toBe(NOT_FOUND);
    expect(await getRun({ payload: { runId: started.runId } }, ctx, d)).toEqual({ state: 'queued', casesN: null, errorCode: null, draft: null });
  });
});

describe('getRun when drafted', () => {
  it('returns the draft with "n of N" counts and status names resolved now', async () => {
    const { d } = deps();
    const started = (await startDiscovery({ payload: { issueTypeId: '10002' } }, ctx, d)) as { runId: string };
    const pipeline = { store: d.store, jira: replay(...TRODJR, (r) => (r.path === '/rest/api/3/field' ? 'P8-fields.json' : null)), lease: { store: memoryLeaseStore() }, enqueue: () => Promise.resolve(), log: () => undefined };
    expect(await collectRun(started.runId, pipeline)).toBe('collected');
    expect(await labelRun(started.runId, pipeline)).toBe('drafted');
    const res = await getRun({ payload: { runId: started.runId } }, ctx, d);
    if (res === NOT_FOUND || !('draft' in res) || res.draft === null) throw new Error('expected a draft');
    expect(res.state).toBe('drafted');
    expect(res.draft.N).toBe(60);
    expect(res.draft.steps.every((st) => st.N === 60 && st.n >= 1 && st.n <= 60)).toBe(true);
    expect(res.draft.steps.map((st) => st.name)).toContain('Done');
    expect(res.draft.edges.length).toBeGreaterThan(0);
  });
});
