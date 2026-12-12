import { afterEach, describe, expect, it, vi } from 'vitest';
import { replay, TRODJR, TRODJR_PROJECT, TRODJR_TASK } from '../../adapters/jira/replay';
import { LEASE_KEY } from '../../adapters/kvs/lease';
import { memoryLeaseStore, recordingQueue } from '../../adapters/sql/pipeline.fakes';
import { memoryRunStore } from '../../adapters/sql/runs.fake';
import { collectRun } from './discovery-collect';
import { labelRun } from './discovery-label';
import { errorDetail, jsonLog } from './pipeline';

/** M1-04: run timings, failures and logs of the discovery consumers, on M0-03's recorded fixtures. */

vi.mock('@forge/api', () => ({ default: {}, assumeTrustedRoute: (p: string) => p }));
vi.mock('@forge/kvs', () => ({ kvs: {} }));
vi.mock('@forge/events', () => ({ Queue: class {} }));
vi.mock('@forge/sql', () => ({ sql: {}, migrationRunner: {} }));

const FIELDS = (r: { path: string }) => (r.path === '/rest/api/3/field' ? 'P8-fields.json' : null);

async function queuedRun() {
  const store = memoryRunStore();
  const procedureId = await store.ensureProcedure(TRODJR_PROJECT, TRODJR_TASK, 'acc-01', 1);
  await store.insertRun({ id: 'run-1', procedureId, startedBy: 'acc-01', at: 1 });
  await store.claimActive(procedureId, 'run-1', 1);
  return store;
}

/** A clock that moves 5 ms per read, so every measured step is > 0. */
const ticking = () => {
  let t = 1_000;
  return () => (t += 5);
};

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe('consumer run timings (M1-04)', () => {
  it('replaying the recorded TRODJR collect writes collect_ms, mine_ms and cases_n; label writes label_ms', async () => {
    const store = await queuedRun();
    const deps = { store, jira: replay(...TRODJR, FIELDS), lease: { store: memoryLeaseStore() }, enqueue: recordingQueue().enqueue, now: ticking(), random: () => 0, log: () => undefined };
    expect(await collectRun('run-1', deps)).toBe('collected');
    const row = store.runs.get('run-1');
    expect(row?.casesN).toBe(60);
    expect(row?.collectMs).toBeGreaterThan(0);
    expect(row?.mineMs).toBeGreaterThan(0);
    expect(await labelRun('run-1', deps)).toBe('drafted');
    expect(store.runs.get('run-1')?.labelMs).toBeGreaterThan(0);
  });

  it('a forced Jira failure writes error_code and a capped error_detail with no user text', async () => {
    const store = await queuedRun();
    const jira = replay(() => ({ status: 503, body: { errorMessages: ['Refund over policy limit for Jane Doe'] } }));
    const deps = { store, jira, lease: { store: memoryLeaseStore() }, enqueue: recordingQueue().enqueue, random: () => 0, log: () => undefined };
    vi.useFakeTimers();
    const pending = collectRun('run-1', deps);
    await vi.runAllTimersAsync();
    expect(await pending).toBe('failed');
    const row = store.runs.get('run-1');
    expect(row?.errorCode).toBe('JIRA_ERROR');
    expect(row?.errorDetail).toBe('jira_error 503 /rest/api/3/field');
    expect(row?.errorDetail).not.toContain('Jane');
  });

  it('errorDetail is capped at 500 characters and never carries exception text', async () => {
    const { JiraError } = await import('../../adapters/jira/http');
    expect(errorDetail(new JiraError('jira_error', 500, `/rest/api/3/${'x'.repeat(900)}`), 'JIRA_ERROR')).toHaveLength(500);
    expect(errorDetail(new Error('Refund for Jane Doe'), 'INTERNAL')).toBe('INTERNAL');
  });
});

describe('consumer logs (M1-04)', () => {
  it('every consumer log line goes through the logger allow-list and carries runId', async () => {
    const lines: string[] = [];
    for (const m of ['log', 'warn', 'error'] as const) vi.spyOn(console, m).mockImplementation((l: unknown) => void lines.push(String(l)));
    const store = await queuedRun();
    // Default `log` (jsonLog): a held lease, then a full collect + label on the recorded fixtures.
    const lease = { store: memoryLeaseStore() };
    const deps = { store, jira: replay(...TRODJR, FIELDS), lease, enqueue: recordingQueue().enqueue, now: ticking(), random: () => 0 };
    lease.store.data.set(LEASE_KEY, { owner: 'other-run', expiresAt: Number.MAX_SAFE_INTEGER });
    await collectRun('run-1', deps);
    lease.store.data.clear();
    await collectRun('run-1', deps);
    await labelRun('run-1', deps);
    const parsed = lines.map((l) => JSON.parse(l) as Record<string, unknown>);
    expect(parsed.length).toBeGreaterThanOrEqual(2);
    expect(parsed.every((l) => l['runId'] === 'run-1' && typeof l['ts'] === 'string' && typeof l['level'] === 'string')).toBe(true);
    expect(parsed.map((l) => [l['event'], l['outcome']])).toContainEqual(['collect', 'collected']);
    expect(parsed.map((l) => [l['event'], l['outcome']])).toContainEqual(['label', 'drafted']);
  });

  it('jsonLog drops fields off the allow-list and picks the level from the outcome', () => {
    const lines: string[] = [];
    vi.spyOn(console, 'log').mockImplementation((l: unknown) => void lines.push(String(l)));
    vi.spyOn(console, 'warn').mockImplementation((l: unknown) => void lines.push(String(l)));
    vi.spyOn(console, 'error').mockImplementation((l: unknown) => void lines.push(String(l)));
    jsonLog({ event: 'collect', runId: 'run-1', outcome: 'failed', code: 'JIRA_ERROR', summary: 'secret text', email: 'a@b.c' });
    jsonLog({ event: 'collect', runId: 'run-1', outcome: 'rate_limited', attempt: 2, delaySec: 31 });
    expect(lines.join('\n')).not.toMatch(/secret text|a@b\.c/);
    expect(lines.map((l) => (JSON.parse(l) as { level: string }).level)).toEqual(['error', 'warn']);
  });
});
