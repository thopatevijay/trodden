import { describe, expect, it, vi } from 'vitest';
import { getSample, listObjects } from '../../adapters/sql/sample';
import { SAMPLE_TOTAL } from '../../domain/sample/plan';
import { parseSampleProperty, parseSampleSchema } from '../../domain/sample/schema';
import type { ResolverRequest } from '../context';
import { NOT_FOUND, type Permissions } from '../guard';
import { forgePush } from '../sample/deps';
import { harness } from '../sample/deps.testkit';
import { response } from '../sample/jira.testkit';
import { sampleResolvers, type SampleResolverKey } from './sample';

vi.mock('@forge/api', () => ({ default: { asUser: () => ({ requestJira: () => Promise.reject(new Error('no live calls')) }) }, assumeTrustedRoute: (p: string) => p }));
vi.mock('@forge/events', () => ({ Queue: class {} }));

const ADMIN = '712020:admin';
const perms = (siteAdmin: boolean): Permissions => ({
  canBrowse: (ids) => Promise.resolve(new Set(ids)),
  isProjectAdmin: () => Promise.resolve(true),
  isSiteAdmin: () => Promise.resolve(siteAdmin),
});
const req = (payload: unknown = {}): ResolverRequest => ({ payload, context: { accountId: ADMIN } });
const KEYS: SampleResolverKey[] = ['sample.status', 'sample.load', 'sample.resume', 'sample.remove', 'sample.adopt', 'sample.simulate'];

describe('sample.* resolvers: site admin only (AC 3)', () => {
  it('a non-site-admin gets not_found from every resolver, and nothing is read, created or queued', async () => {
    const h = harness();
    const r = sampleResolvers({ perms: () => perms(false), deps: () => h.deps });
    for (const key of KEYS) expect(await r[key](req({ projectId: '10202', accountId: ADMIN }))).toEqual(NOT_FOUND);
    expect(h.site.transport.calls).toEqual([]);
    expect(h.db.statements).toEqual([]);
    expect(h.pushes).toEqual([]);
  });

  it('no account in the context is not_found even for an admin check that passes', async () => {
    const h = harness();
    const r = sampleResolvers({ perms: () => perms(true), deps: () => h.deps });
    expect(await r['sample.load']({ payload: {}, context: {} })).toEqual(NOT_FOUND);
    expect(h.site.transport.calls).toEqual([]);
  });
});

describe('sample.load (replaying M0-02 S1–A4)', () => {
  it('creates the project at the first free key, the schema as the user, records every object and queues only { projectId }', async () => {
    const h = harness();
    const r = sampleResolvers({ perms: () => perms(true), deps: () => h.deps });
    expect(await r['sample.status'](req())).toEqual({ ok: true, state: 'none' });
    const out = await r['sample.load'](req({ projectId: '999', key: 'EVIL' }));
    expect(out).toEqual({ ok: true, state: 'seeding', key: 'TROD', done: 0, total: SAMPLE_TOTAL });
    const project = h.site.transport.calls.find((c) => c.method === 'POST' && c.path === '/rest/api/3/project');
    expect(project?.body).toMatchObject({ key: 'TROD', projectTypeKey: 'business', leadAccountId: ADMIN });
    const row = await getSample('10202', h.deps.sql);
    expect(row).toMatchObject({ state: 'seeding', projectKey: 'TROD', total: 52, generation: 2 });
    const schema = parseSampleSchema(JSON.parse(row?.schemaJson ?? 'null'));
    expect(schema).toMatchObject({ projectId: '10202', issueTypeId: '10205', otherIssueTypeId: '10002', schemeId: '10204', currency: 'USD' });
    expect(Object.keys(schema?.fields.team.options ?? {})).toEqual(['Support', 'Finance', 'Finance approvals', 'Legal ops']);
    expect(Object.keys(schema?.fields.accountType.options ?? {})).toEqual(['Enterprise', 'Business', 'Personal']);
    const kinds = (await listObjects('10202', h.deps.sql)).map((o) => o.kind);
    // The recorded schemes are named "TRODSPK: …" (the spike's project), so for TROD they are not the
    // project's own and are never recorded for deletion (admin.test.ts covers the owned case).
    expect(new Set(kinds)).toEqual(new Set(['project', 'field', 'issuetype', 'status', 'workflow', 'workflowscheme']));
    expect(kinds.filter((k) => k === 'field')).toHaveLength(3);
    expect(kinds.filter((k) => k === 'status')).toHaveLength(6);
    const prop = parseSampleProperty(h.site.projects.get('10202')?.properties['trodden.sample']);
    expect(prop?.schema).toEqual(schema);
    expect(h.pushes).toEqual([{ body: { projectId: '10202' } }]);
  });

  it('never assigns the scheme without reading the assignment back (the PUT is 204 even without an ID)', async () => {
    const h = harness();
    await sampleResolvers({ perms: () => perms(true), deps: () => h.deps })['sample.load'](req());
    const paths = h.site.transport.calls.map((c) => `${c.method} ${c.path}`);
    const put = paths.indexOf('PUT /rest/api/3/workflowscheme/project');
    expect(put).toBeGreaterThan(0);
    expect(paths[put + 1]).toBe('GET /rest/api/3/workflowscheme/project?projectId=10202');
    expect(h.site.transport.calls[put]?.body).toEqual({ projectId: '10202', workflowSchemeId: '10204' });
  });

  it('a second load while a sample is live is refused; the next free key is used after TROD is taken', async () => {
    const h = harness();
    const r = sampleResolvers({ perms: () => perms(true), deps: () => h.deps });
    h.site.projects.set('1', { id: '1', key: 'TROD', name: 'Someone else', properties: {} });
    expect(await r['sample.load'](req())).toMatchObject({ state: 'seeding', key: 'TROD2' });
    expect(await r['sample.load'](req())).toEqual({ ok: false, error: 'exists' });
  });

  it('a schema failure leaves a resumable failed sample; resume reruns the schema without a second project', async () => {
    const h = harness();
    const r = sampleResolvers({ perms: () => perms(true), deps: () => h.deps });
    h.site.failWhen = (q) => (q.method === 'POST' && q.path === '/rest/api/3/workflows/create' ? response(403, null) : null);
    expect(await r['sample.load'](req())).toMatchObject({ state: 'failed', reason: 'forbidden', during: 'seeding' });
    expect(h.pushes).toEqual([]);
    h.site.failWhen = null;
    expect(await r['sample.resume'](req())).toMatchObject({ state: 'seeding', key: 'TROD' });
    expect(h.site.transport.calls.filter((c) => c.method === 'POST' && c.path === '/rest/api/3/project')).toHaveLength(1);
    expect(h.pushes).toEqual([{ body: { projectId: '10202' } }]);
  });
});

describe('the loader becomes project admin of the sample (ADR-0030, BL-01)', () => {
  const rolePosts = (h: ReturnType<typeof harness>) => h.site.transport.calls.filter((c) => c.method === 'POST' && /\/role\/\d+$/.test(c.path));

  it("load adds the context account (never the payload's) to the sample project's Administrators role, before the schema", async () => {
    const h = harness();
    const r = sampleResolvers({ perms: () => perms(true), deps: () => h.deps });
    await r['sample.load'](req({ accountId: 'acc-evil', projectId: '1' }));
    expect(rolePosts(h)).toEqual([{ method: 'POST', path: '/rest/api/3/project/10202/role/10002', body: { user: [ADMIN] } }]);
    const paths = h.site.transport.calls.map((c) => `${c.method} ${c.path}`);
    expect(paths.indexOf('POST /rest/api/3/project/10202/role/10002')).toBeLessThan(paths.indexOf('PUT /rest/api/3/project/10202/properties/trodden.sample'));
    expect(h.logs.some((l) => l.includes('"sample_admin_granted"') && l.includes('"outcome":"added"'))).toBe(true);
    expect(h.logs.join('\n')).not.toContain(ADMIN);
  });

  it('resume reads the role again and writes nothing for a user who is already admin', async () => {
    const h = harness();
    const r = sampleResolvers({ perms: () => perms(true), deps: () => h.deps });
    h.site.failWhen = (q) => (q.method === 'POST' && q.path === '/rest/api/3/workflows/create' ? response(403, null) : null);
    await r['sample.load'](req());
    h.site.failWhen = null;
    expect(await r['sample.resume'](req())).toMatchObject({ state: 'seeding' });
    expect(rolePosts(h)).toHaveLength(1);
    expect(h.logs.some((l) => l.includes('"outcome":"already"'))).toBe(true);
  });

  it('a refused grant is logged and never blocks the load', async () => {
    const h = harness();
    const r = sampleResolvers({ perms: () => perms(true), deps: () => h.deps });
    h.site.failWhen = (q) => (q.method === 'POST' && /\/role\/\d+$/.test(q.path) ? response(403, null) : null);
    expect(await r['sample.load'](req())).toEqual({ ok: true, state: 'seeding', key: 'TROD', done: 0, total: SAMPLE_TOTAL });
    expect(h.logs.some((l) => l.includes('"sample_admin_grant_failed"') && l.includes('"code":"forbidden"'))).toBe(true);
  });
});

describe('queue bodies carry only projectId (AC 4)', () => {
  it('forgePush sends { projectId } with a per-sample concurrency key of 1', async () => {
    const pushed: unknown[] = [];
    const push = forgePush({ push: (e: unknown) => (pushed.push(e), Promise.resolve({ jobId: 'j' })) });
    await push({ projectId: '10202', extra: 'x' } as never);
    await push({ projectId: '10202' }, 2000);
    expect(pushed).toEqual([
      { body: { projectId: '10202' }, concurrency: { key: 'sample-10202', limit: 1 } },
      { body: { projectId: '10202' }, concurrency: { key: 'sample-10202', limit: 1 }, delayInSeconds: 900 },
    ]);
  });
});

describe('sample.simulate (M3-05)', () => {
  async function seeded(approved: boolean) {
    const h = harness();
    const r = sampleResolvers({ perms: () => perms(true), deps: () => h.deps });
    await r['sample.load'](req());
    const { runSampleJob } = await import('../consumers/sample-seed');
    while (h.pushes.length > 0) {
      const next = h.pushes.shift();
      if (next !== undefined) await runSampleJob(h.deps, { body: { ...next.body } });
    }
    const schema = parseSampleSchema(JSON.parse((await getSample('10202', h.deps.sql))?.schemaJson ?? 'null'));
    if (approved && schema !== null) {
      h.db.db.exec(`INSERT INTO work_procedure (id, project_id, issue_type_id, owner_account_id, created_by, created_at) VALUES ('proc-s', '10202', '${schema.issueTypeId}', NULL, '${ADMIN}', 1)`);
      h.db.db.exec(`INSERT INTO version (id, procedure_id, n, steps_json, approved_by, approved_at, from_cases, run_id, base_n) VALUES ('v1', 'proc-s', 1, '{}', '${ADMIN}', 1, 50, NULL, 0)`);
    }
    return { h, r };
  }

  it('a non-site-admin is refused with not_found, and no batch is claimed or queued', async () => {
    const { h } = await seeded(true);
    const pushed = h.pushes.length;
    const denied = sampleResolvers({ perms: () => perms(false), deps: () => h.deps });
    expect(await denied['sample.simulate'](req())).toEqual(NOT_FOUND);
    expect(h.db.all('SELECT id FROM sample_batch')).toEqual([]);
    expect(h.pushes).toHaveLength(pushed);
  });

  it('with no approved version it is refused with its reason', async () => {
    const { h, r } = await seeded(false);
    expect(await r['sample.simulate'](req())).toEqual({ ok: false, error: 'no_version' });
    expect(h.db.all('SELECT id FROM sample_batch')).toEqual([]);
  });

  it('a duplicate click while a batch is active starts no second batch; the queue body is { projectId, batchSeed } only', async () => {
    const { h, r } = await seeded(true);
    expect(await r['sample.simulate'](req({ batchSeed: 999, projectId: '1' }))).toMatchObject({ ok: true, state: 'ready', simulation: { batch: { state: 'running', done: 0, total: 10 } } });
    await Promise.all([r['sample.simulate'](req()), r['sample.simulate'](req())]);
    expect(h.db.all('SELECT id FROM sample_batch')).toEqual([{ id: `10202:${SAMPLE_TOTAL}` }]);
    expect(h.pushes.map((p) => p.body)).toEqual([{ projectId: '10202', batchSeed: SAMPLE_TOTAL }]);
  });
});
