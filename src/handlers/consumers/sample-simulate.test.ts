import { describe, expect, it, vi } from 'vitest';
import { getSample, latestBatch, listCases } from '../../adapters/sql/sample';
import { approveVersion } from '../../adapters/sql/versions';
import type { ProcedureId } from '../../domain/ids';
import type { VersionSteps } from '../../domain/procedure/version';
import { SAMPLE_TOTAL } from '../../domain/sample/plan';
import { parseSampleSchema, type SampleSchema } from '../../domain/sample/schema';
import { simulateBatch } from '../../domain/sample/simulate';
import { STALL_MS } from '../../domain/sample/state';
import { loadSample, removeSample, sampleStatus, simulateSample } from '../sample/actions';
import { harness, type Harness } from '../sample/deps.testkit';
import { runSampleJob } from './sample-seed';

vi.mock('@forge/api', () => ({ default: {}, assumeTrustedRoute: (p: string) => p }));
vi.mock('@forge/events', () => ({ Queue: class {} }));

const ADMIN = '712020:admin';
const PROJECT = '10202';
const STEPS = { schema: 1, runId: 'run-s', N: 50, steps: [], branches: [], rejected: [] } as unknown as VersionSteps;

async function drain(h: Harness, max = 60): Promise<string[]> {
  const results: string[] = [];
  for (let i = 0; i < max && h.pushes.length > 0; i++) {
    const next = h.pushes.shift();
    if (next !== undefined) results.push(await runSampleJob(h.deps, { body: { ...next.body } }));
  }
  return results;
}

/** A seeded sample; with `approved`, its refund procedure has v1 (written as M2-08 does). */
async function ready(approved = true): Promise<{ h: Harness; schema: SampleSchema }> {
  const h = harness();
  await loadSample(h.deps, ADMIN);
  await drain(h);
  const schema = parseSampleSchema(JSON.parse((await getSample(PROJECT, h.deps.sql))?.schemaJson ?? 'null'));
  if (schema === null) throw new Error('no schema');
  if (approved) {
    h.db.db.exec(`INSERT INTO work_procedure (id, project_id, issue_type_id, owner_account_id, created_by, created_at) VALUES ('proc-s', '${PROJECT}', '${schema.issueTypeId}', NULL, '${ADMIN}', 1)`);
    await approveVersion({ procedureId: 'proc-s' as ProcedureId, baseN: 0, steps: STEPS, approvedBy: ADMIN, approvedAt: h.clock }, h.deps.sql);
  }
  return { h, schema };
}

const simulated = (h: Harness) => [...h.site.issues.values()].filter((i) => (i.properties['trodden.seed'] as { index: number }).index >= SAMPLE_TOTAL);

describe('Simulate new work (M3-05)', () => {
  it('is unavailable before v1 is approved: the status says why, and simulate refuses with no_version', async () => {
    const { h } = await ready(false);
    expect(await sampleStatus(h.deps)).toMatchObject({ state: 'ready', simulation: { available: false, reason: 'no_version', size: 10, skips: 6 } });
    expect(await simulateSample(h.deps, ADMIN)).toEqual({ ok: false, error: 'no_version' });
    expect(h.pushes).toEqual([]);
    expect(await latestBatch(PROJECT, h.deps.sql)).toBeNull();
  });

  it('a batch resolves 10 tagged cases at seed indexes 52–61, 6 skipping the legal check, each queued for its check', async () => {
    const { h, schema } = await ready();
    expect(await simulateSample(h.deps, ADMIN)).toMatchObject({ state: 'ready', simulation: { available: true, size: 10, skips: 6, batch: { state: 'running', done: 0, total: 10 } } });
    expect(h.pushes.map((p) => p.body)).toEqual([{ projectId: PROJECT, batchSeed: SAMPLE_TOTAL }]);
    expect((await drain(h)).at(-1)).toBe('ready');
    const issues = simulated(h);
    expect(issues).toHaveLength(10);
    expect(issues.map((i) => (i.properties['trodden.seed'] as { index: number }).index).sort((a, b) => a - b)).toEqual(simulateBatch(SAMPLE_TOTAL).map((c) => c.index));
    expect(issues.every((i) => i.resolved && i.labels.includes('trodden-sample'))).toBe(true);
    // Six Enterprise refunds, and no case passes the legal check: the six skip the step their rule expects.
    const enterprise = schema.fields.accountType.options.Enterprise;
    expect(issues.filter((i) => (i.fields[schema.fields.accountType.id] as { id?: string } | undefined)?.id === enterprise)).toHaveLength(6);
    expect(issues.filter((i) => i.log.includes(`status:${schema.statusIds.legalCheck}`))).toHaveLength(0);
    expect([...h.checks].sort()).toEqual(issues.map((i) => i.id).sort());
    expect(await sampleStatus(h.deps)).toMatchObject({ state: 'ready', simulation: { batch: { state: 'done', done: 10, total: 10 } } });
    expect((await getSample(PROJECT, h.deps.sql))?.state).toBe('ready');
  });

  it('a second click while a batch runs starts no second batch; after it finishes, the next click uses new seed indexes', async () => {
    const { h } = await ready();
    await simulateSample(h.deps, ADMIN);
    await simulateSample(h.deps, ADMIN);
    await Promise.all([simulateSample(h.deps, ADMIN), simulateSample(h.deps, ADMIN)]);
    expect(h.pushes).toHaveLength(1);
    expect(h.db.all('SELECT id FROM sample_batch')).toEqual([{ id: `${PROJECT}:${SAMPLE_TOTAL}` }]);
    await drain(h);
    await simulateSample(h.deps, ADMIN);
    expect(h.pushes.map((p) => p.body)).toEqual([{ projectId: PROJECT, batchSeed: SAMPLE_TOTAL + 10 }]);
    await drain(h);
    expect(simulated(h)).toHaveLength(20);
    expect(new Set(h.checks).size).toBe(20);
  });

  it('a batch killed mid-way, then retried, ends with exactly 10 cases and no duplicate seed index', async () => {
    const { h } = await ready();
    await simulateSample(h.deps, ADMIN);
    let moves = 0;
    h.site.failWhen = (q) => (q.path.endsWith('/transitions') && ++moves > 17 ? new Error('consumer killed') : null);
    expect(await drain(h)).toEqual(['failed']);
    const partial = simulated(h).length;
    expect(partial).toBeGreaterThan(0);
    expect(await sampleStatus(h.deps)).toMatchObject({ simulation: { batch: { state: 'failed', failed: 'other' } } });
    h.site.failWhen = null;
    await simulateSample(h.deps, ADMIN);
    expect((await drain(h)).at(-1)).toBe('ready');
    const indexes = simulated(h).map((i) => (i.properties['trodden.seed'] as { index: number }).index);
    expect(indexes).toHaveLength(10);
    expect(new Set(indexes).size).toBe(10);
    expect((await listCases(PROJECT, h.deps.sql)).filter((c) => c.seedIndex >= SAMPLE_TOTAL && c.done)).toHaveLength(10);
  });

  it('a stalled batch (no progress for 5 min) shows failed: stalled and resumes on the next click', async () => {
    const { h } = await ready();
    await simulateSample(h.deps, ADMIN);
    h.pushes.length = 0;
    h.clock += STALL_MS + 1;
    expect(await sampleStatus(h.deps)).toMatchObject({ simulation: { batch: { state: 'failed', failed: 'stalled' } } });
    await simulateSample(h.deps, ADMIN);
    expect(h.pushes.map((p) => p.body)).toEqual([{ projectId: PROJECT, batchSeed: SAMPLE_TOTAL }]);
    expect((await drain(h)).at(-1)).toBe('ready');
    expect(simulated(h)).toHaveLength(10);
  });

  it('a batch job for a sample that is being removed does nothing', async () => {
    const { h } = await ready();
    await simulateSample(h.deps, ADMIN);
    const job = h.pushes.shift();
    await removeSample(h.deps, ADMIN);
    expect(await runSampleJob(h.deps, { body: { ...job?.body } })).toBe('skipped');
    expect(simulated(h)).toHaveLength(0);
  });

  it('Remove sample after a batch deletes the project, simulated cases included (all are tagged)', async () => {
    const { h } = await ready();
    await simulateSample(h.deps, ADMIN);
    await drain(h);
    expect(simulated(h)).toHaveLength(10);
    await removeSample(h.deps, ADMIN);
    expect((await drain(h)).at(-1)).toBe('ready');
    expect(await sampleStatus(h.deps)).toMatchObject({ state: 'removed' });
    expect(h.site.deleted.some((p) => p.startsWith(`/rest/api/3/project/${PROJECT}`))).toBe(true);
  });

  it('rejects a malformed batchSeed', async () => {
    const { h } = await ready();
    expect(await runSampleJob(h.deps, { body: { projectId: PROJECT, batchSeed: 'x' } })).toBe('skipped');
    expect(await runSampleJob(h.deps, { body: { projectId: PROJECT, batchSeed: SAMPLE_TOTAL } })).toBe('skipped');
  });
});
