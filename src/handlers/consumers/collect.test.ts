import { describe, expect, it, vi } from 'vitest';
import { expectTypeOf } from 'vitest';
import { replay, TRODJR, TRODJR_PROJECT, TRODJR_TASK } from '../../adapters/jira/replay';
import { memoryRunStore } from '../../adapters/sql/runs.fake';
import { validateDraft } from '../../domain/invariants';
import { collectRun, type CollectPayload, type RunResult } from './collect';

vi.mock('@forge/api', () => ({ default: {}, assumeTrustedRoute: (p: string) => p }));
vi.mock('@forge/sql', () => ({ sql: {}, migrationRunner: {} }));

const quiet = { log: () => undefined, now: () => 1_000 };

async function queuedRun() {
  const store = memoryRunStore();
  const procedureId = await store.ensureProcedure(TRODJR_PROJECT, TRODJR_TASK, 'acc-01', 1);
  await store.insertRun({ id: 'run-1', procedureId, startedBy: 'acc-01', at: 1 });
  await store.claimActive(procedureId, 'run-1', 1);
  return { store, procedureId };
}

describe('collect consumer', () => {
  it('replays the recorded TRODJR fixtures end to end into a draft that passes validateDraft', async () => {
    const { store } = await queuedRun();
    const jira = replay(...TRODJR);
    expect(await collectRun('run-1', { store, jira, ...quiet })).toBe('drafted');
    const run = await store.getRun('run-1');
    expect(run).toMatchObject({ state: 'drafted', casesN: 60 });
    const result = JSON.parse((await store.getResult('run-1')) ?? '{}') as RunResult;
    expect(result).toMatchObject({ version: 1, miner: 'naive' });
    expect(result.draft.N).toBe(60);
    expect(validateDraft(result.draft)).toEqual([]);
    expect(result.draft.steps.every((s) => /^status:\d+$/.test(s.activityId) && s.support.N === 60)).toBe(true);
    expect(store.active.size).toBe(0);
    // Collected as the app: search then the changelog, IDs only.
    expect(jira.calls.map((c) => c.path)).toEqual(['/rest/api/3/search/jql', '/rest/api/3/changelog/bulkfetch']);
  });

  it('a redelivered { runId } for a drafted run writes nothing new', async () => {
    const { store } = await queuedRun();
    await collectRun('run-1', { store, jira: replay(...TRODJR), ...quiet });
    const writes = store.writes.length;
    const jira = replay(...TRODJR);
    expect(await collectRun('run-1', { store, jira, ...quiet })).toBe('noop');
    expect(store.writes.length).toBe(writes);
    expect(jira.calls).toHaveLength(0);
  });

  it.each([
    [429, 'rate_limited'],
    [503, 'jira_error'],
  ])('a Jira %s fails the run with error_code %s and releases the lock', async (status, code) => {
    const { store } = await queuedRun();
    expect(await collectRun('run-1', { store, jira: replay(() => ({ status, body: {} })), ...quiet })).toBe('failed');
    expect(await store.getRun('run-1')).toMatchObject({ state: 'failed', errorCode: code });
    expect(store.results.size).toBe(0);
    expect(store.active.size).toBe(0);
  });

  it('a work type with no resolved items fails with no_resolved_items', async () => {
    const { store } = await queuedRun();
    const jira = replay(() => ({ status: 200, body: { issues: [], isLast: true } }));
    expect(await collectRun('run-1', { store, jira, ...quiet })).toBe('failed');
    expect(await store.getRun('run-1')).toMatchObject({ errorCode: 'no_resolved_items' });
  });

  it('an unknown run is a no-op', async () => {
    expect(await collectRun('nope', { store: memoryRunStore(), jira: replay(), ...quiet })).toBe('noop');
  });

  it('the queue payload type is exactly { runId: string }', () => {
    expectTypeOf<CollectPayload>().toEqualTypeOf<{ runId: string }>();
  });
});
