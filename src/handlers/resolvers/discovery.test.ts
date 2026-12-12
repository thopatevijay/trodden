import { describe, expect, it, vi } from 'vitest';
import { replay, TRODJR, TRODJR_PROJECT } from '../../adapters/jira/replay';
import { memoryRunStore } from '../../adapters/sql/runs.fake';
import type { AccountId, ProjectId } from '../../domain/ids';
import type { DiscoveryEvent } from '../consumers/pipeline';
import { guarded, NOT_FOUND, type Permissions } from '../guard';
import { start, status } from './discovery';
import type { PageDeps } from './projectPage';

vi.mock('@forge/api', () => ({ default: {}, assumeTrustedRoute: (p: string) => p }));
vi.mock('@forge/sql', () => ({ sql: {}, migrationRunner: {} }));
vi.mock('@forge/events', () => ({ Queue: class {} }));
vi.mock('@forge/kvs', () => ({ kvs: {} }));

const ctx = { accountId: 'acc-01' as AccountId, projectId: TRODJR_PROJECT as ProjectId };

function deps() {
  const sent: DiscoveryEvent[] = [];
  let t = 1_000;
  const d: PageDeps = {
    store: memoryRunStore(),
    userJira: replay(...TRODJR),
    appJira: replay(...TRODJR),
    canStart: () => Promise.resolve(true),
    enqueue: (e) => {
      sent.splice(sent.length, 0, e);
      return Promise.resolve();
    },
    migrated: () => Promise.resolve({ state: 'ready', applied: [] }),
    now: () => t++,
  };
  return { d, sent };
}

describe('discovery.start', () => {
  it('ignores a payload carrying another project’s ID: the run is for the context project', async () => {
    const { d } = deps();
    await start({ payload: { issueTypeId: '10002', projectId: '10016' } }, ctx, d);
    expect([...(d.store as ReturnType<typeof memoryRunStore>).runs.values()][0]).toMatchObject({ projectId: '10214' });
  });

  it('a second start while a run is active returns the same runId; exactly one { runId } is pushed', async () => {
    const { d, sent } = deps();
    const a = await start({ payload: { issueTypeId: '10002' } }, ctx, d);
    const b = await start({ payload: { issueTypeId: '10002' } }, ctx, d);
    expect(b).toEqual({ state: 'started', runId: (a as { runId: string }).runId, existing: true });
    expect(sent).toHaveLength(1);
    expect(Object.keys(sent[0] ?? {})).toEqual(['runId']);
  });

  it('a lost race for run_active returns the winner and retires the loser', async () => {
    const { d, sent } = deps();
    const store = d.store as ReturnType<typeof memoryRunStore>;
    const claim = store.claimActive.bind(store);
    store.claimActive = async (procedureId, _runId, at) => {
      await claim(procedureId, 'winner-run', at);
      return false;
    };
    expect(await start({ payload: { issueTypeId: '10002' } }, ctx, d)).toEqual({ state: 'started', runId: 'winner-run', existing: true });
    expect([...store.runs.values()].find((r) => r.id !== 'winner-run')).toMatchObject({ state: 'failed', errorCode: 'SUPERSEDED' });
    expect(sent).toHaveLength(0);
  });
});

describe('discovery.status', () => {
  it('returns state, step, counts and error code for the context project’s run', async () => {
    const { d } = deps();
    const { runId } = (await start({ payload: { issueTypeId: '10002' } }, ctx, d)) as { runId: string };
    expect(await status({ payload: { runId } }, ctx, d)).toEqual({ state: 'queued', step: null, casesN: null, errorCode: null });
    expect(await status({ payload: { runId } }, { ...ctx, projectId: '10016' as ProjectId }, d)).toBe(NOT_FOUND);
    expect(await status({ payload: { runId: 'nope' } }, ctx, d)).toBe(NOT_FOUND);
  });

  it('a user without BROWSE gets "not found" (the guard)', async () => {
    const { d } = deps();
    const { runId } = (await start({ payload: { issueTypeId: '10002' } }, ctx, d)) as { runId: string };
    const noBrowse: Permissions = { canBrowse: () => Promise.resolve(new Set()), isProjectAdmin: () => Promise.resolve(false), isSiteAdmin: () => Promise.resolve(false) };
    const resolver = guarded('browse', (req, c) => status(req, c, d), () => noBrowse);
    const res = await resolver({ payload: { runId }, context: { accountId: 'acc-01', extension: { project: { id: '10214' } } } });
    expect(res).toBe(NOT_FOUND);
  });
});
