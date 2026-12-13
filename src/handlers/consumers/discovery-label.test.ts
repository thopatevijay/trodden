import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import type { ChatResponse } from '@forge/llm';
import type { HarnessDeps } from '../../adapters/llm/harness';
import { replay, TRODJR, TRODJR_PROJECT, TRODJR_TASK } from '../../adapters/jira/replay';
import { memoryLeaseStore, recordingQueue } from '../../adapters/sql/pipeline.fakes';
import { memoryRunStore } from '../../adapters/sql/runs.fake';
import { collectRun } from './discovery-collect';
import { labelRun, llmLabels, type LabelDraft, type RunLabels } from './discovery-label';

vi.mock('@forge/api', () => ({ default: {}, assumeTrustedRoute: (p: string) => p }));
vi.mock('@forge/kvs', () => ({ kvs: {}, Filter: class {}, FilterConditions: {} }));
vi.mock('@forge/llm', () => ({ chat: vi.fn() }));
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

const L1 = JSON.parse(readFileSync('fixtures/llm/L1-label-steps-forced-tool.json', 'utf8')) as { response: ChatResponse };
/** The recorded L1 response with its arguments replaced: same envelope, finish reason and usage. */
function recordedWith(args: unknown): ChatResponse {
  const choice = L1.response.choices[0];
  const call = choice?.message.tool_calls?.[0];
  if (choice === undefined || call === undefined) throw new Error('bad fixture');
  return { ...L1.response, choices: [{ ...choice, message: { ...choice.message, tool_calls: [{ ...call, function: { ...call.function, arguments: JSON.stringify(args) as unknown as object } }] } }] };
}
const L7 = JSON.parse(readFileSync('fixtures/llm/L7-unknown-model.json', 'utf8')) as { error: Record<string, unknown> };
const L8 = JSON.parse(readFileSync('fixtures/llm/L8-moderation-card-number.json', 'utf8')) as { response: ChatResponse };

function harness(reply: () => Promise<ChatResponse>, opts: { kill?: boolean } = {}) {
  const chat = vi.fn(reply);
  let calls = 0;
  const deps: HarnessDeps = {
    chat,
    killSwitch: () => Promise.resolve(opts.kill === true),
    dailyCap: () => Promise.resolve(400_000),
    tokensToday: () => Promise.resolve({ tokensIn: 0, tokensOut: 0, calls: 0 }),
    addTokens: () => Promise.resolve(),
    callsUsed: () => Promise.resolve(calls),
    recordUsage: () => Promise.resolve((calls += 1)),
    log: () => undefined,
  };
  return { deps, chat };
}

describe('discovery-label with the LLM labeller (M2-06)', () => {
  it('writes accepted labels once to run_label and records outcome llm; run_result is untouched', async () => {
    const { store, deps } = await collected();
    const before = await store.getResult('run-1');
    const result = JSON.parse(before ?? 'null') as { draft: { steps: { key: string }[] } };
    const keys = result.draft.steps.map((s) => s.key);
    const h = harness(() => Promise.resolve(recordedWith({ steps: [...keys.map((key, i) => ({ key, label: `Step ${i + 1}` })), { key: 'status:99999', label: 'Injected' }] })));
    const written: { runId: string; json: string }[] = [];
    const labeller = llmLabels({ jira: deps.jira, harness: h.deps, writeLabels: (runId, json) => (written.push({ runId, json }), Promise.resolve(true)), log: () => undefined });
    expect(await labelRun('run-1', deps, labeller)).toBe('drafted');
    expect(h.chat).toHaveBeenCalledTimes(1);
    expect(store.steps.get('run-1:label')?.outcome).toBe('llm');
    expect(await store.getResult('run-1')).toBe(before);
    const stored = JSON.parse(written[0]?.json ?? '{}') as RunLabels;
    expect(Object.keys(stored.labels)).toEqual(keys);
    expect(stored.dropped).toBe(1);
    expect(stored.prompt).toBe('label-v1');
  });

  it.each([
    ['recorded error L7', () => Promise.reject(Object.assign(new Error('recorded'), L7.error)), 'fallback:llm_error', 1],
    ['moderation block', () => Promise.reject(Object.assign(new Error('blocked'), { status: 400, code: 'FORGE_LLMS_CONTENT_MODERATION' })), 'fallback:moderated', 1],
    ['recorded L8 (no tool call), retried once', () => Promise.resolve(L8.response), 'fallback:invalid_output', 2],
  ] as const)('%s: the run still reaches drafted with Jira names', async (_, reply, outcome, calls) => {
    const { store, deps } = await collected();
    const h = harness(reply);
    const written: string[] = [];
    expect(await labelRun('run-1', deps, llmLabels({ jira: deps.jira, harness: h.deps, writeLabels: (_r, j) => (written.push(j), Promise.resolve(true)) }))).toBe('drafted');
    expect(await store.getRun('run-1')).toMatchObject({ state: 'drafted', step: 'labelled' });
    expect(store.steps.get('run-1:label')?.outcome).toBe(outcome);
    expect(h.chat).toHaveBeenCalledTimes(calls);
    expect(written).toEqual([]);
    expect(store.active.size).toBe(0);
  });

  it('a timeout falls back and the run is drafted', async () => {
    vi.useFakeTimers();
    try {
      const { store, deps } = await collected();
      const h = harness(() => new Promise<ChatResponse>(() => undefined));
      const p = labelRun('run-1', deps, llmLabels({ jira: deps.jira, harness: h.deps, writeLabels: () => Promise.resolve(true) }));
      await vi.advanceTimersByTimeAsync(20_001);
      expect(await p).toBe('drafted');
      expect(store.steps.get('run-1:label')?.outcome).toBe('fallback:timeout');
    } finally {
      vi.useRealTimers();
    }
  });

  it('kill switch on: no chat() call, outcome fallback:kill_switch, still drafted', async () => {
    const { store, deps } = await collected();
    const h = harness(() => Promise.resolve(L1.response), { kill: true });
    expect(await labelRun('run-1', deps, llmLabels({ jira: deps.jira, harness: h.deps }))).toBe('drafted');
    expect(h.chat).not.toHaveBeenCalled();
    expect(store.steps.get('run-1:label')?.outcome).toBe('fallback:kill_switch');
  });
});
