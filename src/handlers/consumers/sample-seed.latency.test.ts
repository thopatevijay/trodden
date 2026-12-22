import { describe, expect, it, vi } from 'vitest';
import type { AdminRequest, AdminResponse, AdminTransport } from '../../adapters/jira/admin';
import { getSample } from '../../adapters/sql/sample';
import { approveVersion } from '../../adapters/sql/versions';
import type { ProcedureId } from '../../domain/ids';
import type { VersionSteps } from '../../domain/procedure/version';
import { SAMPLE_TOTAL, planCase } from '../../domain/sample/plan';
import { parseSampleSchema } from '../../domain/sample/schema';
import { loadSample, simulateSample } from '../sample/actions';
import type { SampleDeps } from '../sample/deps';
import { harness, type Harness } from '../sample/deps.testkit';
import { SEED_CONCURRENCY } from '../sample/seed';
import { runSampleJob } from './sample-seed';

vi.mock('@forge/api', () => ({ default: {}, assumeTrustedRoute: (p: string) => p }));
vi.mock('@forge/events', () => ({ Queue: class {} }));

const ADMIN = '712020:admin';
const PROJECT = '10202';
const STEPS = { schema: 1, runId: 'run-s', N: 50, steps: [], branches: [], rejected: [] } as unknown as VersionSteps;

/**
 * A fake clock in Jira round trips (v1.0.3, docs/evidence/judge-path-timing.md). Every call waits for
 * the next tick; a tick fires only when the process is idle, so every call the seeder can start
 * concurrently is in that tick. `ticks` is the seed's critical path in Jira latencies, the number that
 * multiplies the site's per-call latency into the wait a judge sees. SQL is synchronous here (SQLite),
 * so it costs no ticks: the bound is on Jira round trips only.
 */
function ticking(inner: AdminTransport): { transport: AdminTransport; stats: () => { ticks: number; calls: number; maxInFlight: number }; stop: () => void } {
  let waiting: (() => void)[] = [];
  let ticks = 0;
  let calls = 0;
  let inFlight = 0;
  let maxInFlight = 0;
  let running = true;
  const pump = async (): Promise<void> => {
    while (running) {
      await new Promise<void>((r) => setImmediate(r));
      if (waiting.length === 0) continue;
      ticks++;
      const batch = waiting;
      waiting = [];
      for (const release of batch) release();
    }
  };
  void pump();
  const transport: AdminTransport = async (req: AdminRequest): Promise<AdminResponse> => {
    calls++;
    inFlight++;
    maxInFlight = Math.max(maxInFlight, inFlight);
    try {
      await new Promise<void>((r) => waiting.push(r));
      return await inner(req);
    } finally {
      inFlight--;
    }
  };
  return { transport, stats: () => ({ ticks, calls, maxInFlight }), stop: () => void (running = false) };
}

/** Team PUTs the plan needs for seed indexes [from, to): one per step whose team differs from the previous step's. */
function teamChanges(from: number, to: number): number {
  let n = 0;
  for (let i = from; i < to; i++) {
    const steps = planCase(i)?.steps ?? [];
    for (let k = 1; k < steps.length; k++) if (steps[k]?.team !== steps[k - 1]?.team) n++;
  }
  return n;
}

async function drainWith(h: Harness, deps: SampleDeps): Promise<string[]> {
  const results: string[] = [];
  for (let i = 0; i < 60 && h.pushes.length > 0; i++) {
    const next = h.pushes.shift();
    if (next !== undefined) results.push(await runSampleJob(deps, { body: { ...next.body } }));
  }
  return results;
}

async function timed(h: Harness): Promise<{ results: string[]; ticks: number; calls: number; maxInFlight: number }> {
  const clock = ticking(h.deps.app);
  try {
    const results = await drainWith(h, { ...h.deps, app: clock.transport });
    return { results, ...clock.stats() };
  } finally {
    clock.stop();
  }
}

describe('sample seeding latency, in Jira round trips (v1.0.3 judge-path waits)', () => {
  it('Load sample: 52 cases, 328 Jira calls (v1.0.3: 430), 12 at a time, in at most 45 round trips (v1.0.2, 6 at a time: 76)', async () => {
    const h = harness();
    await loadSample(h.deps, ADMIN);
    const before = h.site.transport.calls.length;
    const run = await timed(h);
    expect(run.results.at(-1)).toBe('ready');
    expect(h.site.issues.size).toBe(SAMPLE_TOTAL);
    // v1.0.4 (ADR-0021, 2026-12-22): one permission preflight and one transitions read per round, and a
    // Team PUT only when the step's team changes: 430 − 104 unchanged-team PUTs + 2 reads.
    const seed = h.site.transport.calls.slice(before);
    expect(seed.filter((c) => c.path.startsWith('/rest/api/3/mypermissions?'))).toHaveLength(1);
    expect(seed.filter((c) => c.method === 'GET' && c.path.endsWith('/transitions'))).toHaveLength(1);
    expect(seed.filter((c) => c.method === 'PUT' && /^\/rest\/api\/3\/issue\/\d+$/.test(c.path))).toHaveLength(teamChanges(0, SAMPLE_TOTAL));
    expect(run.calls).toBe(328);
    expect(run.maxInFlight).toBe(SEED_CONCURRENCY);
    expect(SEED_CONCURRENCY).toBe(12);
    expect(run.ticks).toBeLessThanOrEqual(45);
  });

  it('the round lines carry the round\'s wall time (`ms`), so the logs separate the seed from the queue hop', async () => {
    const h = harness();
    await loadSample(h.deps, ADMIN);
    await drainWith(h, h.deps);
    const round = h.logs.map((l) => JSON.parse(l) as { event: string; ms?: unknown }).find((l) => l.event === 'sample_seed_round');
    expect(typeof round?.ms).toBe('number');
    expect(round?.ms).toBeGreaterThan(0);
  });

  it('Simulate new work: the batch of 10 runs in one wave, 55 calls (v1.0.3: 74), in at most 9 round trips (v1.0.2: 14)', async () => {
    const h = harness();
    await loadSample(h.deps, ADMIN);
    await drainWith(h, h.deps);
    const schema = parseSampleSchema(JSON.parse((await getSample(PROJECT, h.deps.sql))?.schemaJson ?? 'null'));
    if (schema === null) throw new Error('no schema');
    h.db.db.exec(`INSERT INTO work_procedure (id, project_id, issue_type_id, owner_account_id, created_by, created_at) VALUES ('proc-s', '${PROJECT}', '${schema.issueTypeId}', NULL, '${ADMIN}', 1)`);
    await approveVersion({ procedureId: 'proc-s' as ProcedureId, baseN: 0, steps: STEPS, approvedBy: ADMIN, approvedAt: h.clock }, h.deps.sql);
    await simulateSample(h.deps, ADMIN);
    const run = await timed(h);
    expect(run.results.at(-1)).toBe('ready');
    expect(h.checks).toHaveLength(10);
    // No preflight on a simulate batch (the sample already seeded); one transitions read; Team PUTs only on a change.
    expect(run.calls).toBe(55);
    expect(run.maxInFlight).toBe(10);
    expect(run.ticks).toBeLessThanOrEqual(9);
  });
});
