import { describe, expect, it, vi } from 'vitest';
import { replay, TRODJR, TRODJR_PROJECT, TRODJR_TASK } from '../../adapters/jira/replay';
import { memoryLeaseStore, recordingQueue } from '../../adapters/sql/pipeline.fakes';
import { memoryRunStore } from '../../adapters/sql/runs.fake';
import { collectRun } from './discovery-collect';
import { labelRun, type LabelDraft } from './discovery-label';

vi.mock('@forge/api', () => ({ default: {}, assumeTrustedRoute: (p: string) => p }));
vi.mock('@forge/kvs', () => ({ kvs: {} }));
vi.mock('@forge/events', () => ({ Queue: class {} }));
vi.mock('@forge/sql', () => ({ sql: {}, migrationRunner: {} }));

async function collected() {
  const store = memoryRunStore();
  const procedureId = await store.ensureProcedure(TRODJR_PROJECT, TRODJR_TASK, 'acc-01', 1);
  await store.insertRun({ id: 'run-1', procedureId, startedBy: 'acc-01', at: 1 });
  await store.claimActive(procedureId, 'run-1', 1);
  const queue = recordingQueue();
  const deps = { store, jira: replay(...TRODJR, (r) => (r.path === '/rest/api/3/field' ? 'P8-fields.json' : null)), lease: { store: memoryLeaseStore() }, enqueue: queue.enqueue, log: () => undefined };
  await collectRun('run-1', deps);
  return { store, deps, queue };
}

describe('discovery-label', () => {
  it('marks every step deterministic and moves mining → labelling → drafted, releasing run_active', async () => {
    const { store, deps } = await collected();
    expect(await labelRun('run-1', deps)).toBe('drafted');
    expect(await store.getRun('run-1')).toMatchObject({ state: 'drafted', step: 'labelled' });
    expect(store.steps.get('run-1:label')).toMatchObject({ attempts: 1, outcome: 'deterministic' });
    expect(store.active.size).toBe(0);
  });

  it('a duplicate label delivery changes nothing', async () => {
    const { store, deps } = await collected();
    await labelRun('run-1', deps);
    const writes = store.writes.length;
    expect(await labelRun('run-1', deps)).toBe('noop');
    expect(store.writes.length).toBe(writes);
  });

  it('acks a run that has not been collected yet', async () => {
    const store = memoryRunStore();
    const procedureId = await store.ensureProcedure('10214', '10002', 'acc-01', 1);
    await store.insertRun({ id: 'run-2', procedureId, startedBy: 'acc-01', at: 1 });
    expect(await labelRun('run-2', { store, jira: replay(), enqueue: () => Promise.resolve(), log: () => undefined })).toBe('noop');
    expect(await store.getRun('run-2')).toMatchObject({ state: 'queued' });
  });

  it('is the seam where M2-06 plugs in: the labeller sees the draft and reports its source', async () => {
    const { deps } = await collected();
    const seen: number[] = [];
    const llm: LabelDraft = (result) => {
      seen.splice(0, 0, result.draft.steps.length);
      return Promise.resolve({ source: 'llm' });
    };
    expect(await labelRun('run-1', deps, llm)).toBe('drafted');
    expect(seen).toEqual([4]);
    expect(deps.store.steps.get('run-1:label')?.outcome).toBe('llm');
  });
});
