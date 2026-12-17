import { beforeEach, describe, expect, it, vi } from 'vitest';
import { CONNECTION_KEY } from '../../adapters/graph/connection';
import type { KeyValueStore } from '../../adapters/kvs/store';
import { sqliteDb, type SqliteDb } from '../../adapters/sql/sqlite.testkit';
import { TWG_SQL } from '../../adapters/sql/twg';
import { GUARD } from '../guard';
import { RETRY_ALL_KEY, RETRY_ALL_WINDOW_MS, twgRetryAll, twgStatus, type TwgAdminDeps } from './twg';

const stub = vi.hoisted((): { siteAdmin: boolean; deps: unknown; jira: string[]; graph: string[]; pushed: unknown[] } => ({
  siteAdmin: false,
  deps: null,
  /** Every outbound call the resolvers could make: Jira (as user or app), Teamwork Graph, the queue. */
  jira: [],
  graph: [],
  pushed: [],
}));

vi.mock('@forge/api', () => {
  const requestJira = (path: unknown) => (stub.jira.push(String(path)), Promise.reject(new Error('no Jira calls')));
  return { default: { asUser: () => ({ requestJira }), asApp: () => ({ requestJira }) }, route: (s: TemplateStringsArray) => s.join(''), assumeTrustedRoute: (p: string) => p };
});
vi.mock('@forge/teamwork-graph', () => ({
  graph: new Proxy({}, { get: (_t, op) => () => (stub.graph.push(String(op)), Promise.reject(new Error('no Teamwork Graph calls'))) }),
}));
vi.mock('@forge/events', () => ({ Queue: class { push(events: unknown) { stub.pushed.push(events); return Promise.resolve(); } } }));
vi.mock('@forge/sql', () => ({ sql: {}, migrationRunner: {} }));
vi.mock('@forge/kvs', () => ({ kvs: {} }));
vi.mock('../../adapters/permissions', async (orig) => ({ ...(await orig<typeof import('../../adapters/permissions')>()), isSiteAdmin: () => Promise.resolve(stub.siteAdmin) }));
// The resolver map caches its deps on first use, so they forward to whatever this test set.
vi.mock('./twg', async (orig) => ({ ...(await orig<typeof import('./twg')>()), forgeTwgAdminDeps: () => new Proxy({}, { get: (_t, k) => (stub.deps as Record<string | symbol, unknown>)[k] }) }));

const NOW = Date.UTC(2026, 11, 17, 10);

function memoryKvs(init: Record<string, unknown> = {}): KeyValueStore & { map: Map<string, unknown> } {
  const map = new Map<string, unknown>(Object.entries(init));
  return { map, get: <T>(k: string) => Promise.resolve(map.get(k) as T | undefined), set: <T>(k: string, v: T) => Promise.resolve(void map.set(k, v)) };
}

/**
 * Seven procedures, each current version in one state, plus a superseded version and a procedure
 * retired after its approval: published 1, pending 2 (pending + not connected), failed 2 (failed +
 * unpublishable). The retired one and the superseded v1 are never counted.
 */
function seeded(): SqliteDb {
  const t = sqliteDb();
  const p = t.db.prepare('INSERT INTO work_procedure (id, project_id, issue_type_id, created_by, created_at, retired_at) VALUES (?, ?, ?, ?, 1, ?)');
  const procs: [string, string, number | null][] = [['proc-done', '10002', null], ['proc-pending', '10003', null], ['proc-nc', '10004', null], ['proc-failed', '10005', null], ['proc-unpub', '10006', null], ['proc-retired', '10007', 50], ['proc-revived', '10008', 5]];
  for (const [id, type, retired] of procs) p.run(id, '10214', type, 'acc-1', retired);
  const v = t.db.prepare("INSERT INTO version (id, procedure_id, n, steps_json, approved_by, approved_at, from_cases, base_n, twg_status, twg_reason) VALUES (?, ?, ?, '[]', 'acc-1', ?, 60, 0, ?, ?)");
  v.run('v-done-1', 'proc-done', 1, 10, 'failed', 'twg_503'); // superseded by v2: not counted, not retried
  v.run('v-done-2', 'proc-done', 2, 20, 'done', 'audience:k1');
  v.run('v-pending', 'proc-pending', 1, 10, 'pending', null);
  v.run('v-nc', 'proc-nc', 1, 10, 'not_published', 'not_connected');
  v.run('v-failed', 'proc-failed', 1, 10, 'failed', 'twg_503');
  v.run('v-unpub', 'proc-unpub', 1, 10, 'not_published', 'unpublishable:anyone:k2');
  v.run('v-retired', 'proc-retired', 1, 10, 'pending', null); // retired after approval: excluded
  v.run('v-revived', 'proc-revived', 1, 10, 'done', 'audience:k3'); // retired before this approval: current
  return t;
}

function deps(t: SqliteDb, opts: { connected?: boolean; now?: () => number; push?: TwgAdminDeps['push'] } = {}) {
  const store = memoryKvs(opts.connected === false ? {} : { [CONNECTION_KEY]: { connectionId: 'connection-01', at: 1 } });
  const pushes: string[][] = [];
  const d: TwgAdminDeps = {
    migrated: () => Promise.resolve({ state: 'ready', applied: [] }),
    store,
    client: { driver: t.driver },
    push: opts.push ?? ((ids) => Promise.resolve(void pushes.push([...ids]))),
    now: opts.now ?? (() => NOW),
    log: () => undefined,
  };
  return { d, store, pushes };
}

const statusOf = (t: SqliteDb, id: string) => t.all<{ twg_status: string }>('SELECT twg_status FROM version WHERE id = ?', id)[0]?.twg_status;
const adminReq = { context: { accountId: '557058:admin-1' } };

beforeEach(() => {
  stub.siteAdmin = false;
  stub.deps = null;
  stub.jira.length = 0;
  stub.graph.length = 0;
  stub.pushed.length = 0;
});

describe('twg.status (M4-08)', () => {
  it('not connected: the stored connection ID is absent, and versions waiting for it count as pending', async () => {
    const t = seeded();
    const res = await twgStatus(deps(t, { connected: false }).d);
    expect(res).toEqual({ state: 'ready', connection: 'not_connected', counts: { published: 2, pending: 2, failed: 2 } });
  });

  it('connected: published, pending and failed counts over current versions, in one SQL statement', async () => {
    const t = seeded();
    t.statements.length = 0;
    const res = await twgStatus(deps(t).d);
    expect(res).toEqual({ state: 'ready', connection: 'connected', counts: { published: 2, pending: 2, failed: 2 } });
    expect(t.statements.map((s) => s.sql)).toEqual([TWG_SQL.counts]);
  });

  it('a procedure retired after its current version is excluded, and a superseded version is never counted', async () => {
    const t = seeded();
    const before = await twgStatus(deps(t).d);
    t.db.exec("UPDATE work_procedure SET retired_at = 30 WHERE id = 'proc-done'");
    t.db.exec("UPDATE version SET twg_status = 'failed', twg_reason = 'twg_503' WHERE id = 'v-retired'");
    const after = await twgStatus(deps(t).d);
    expect(before).toMatchObject({ counts: { published: 2 } });
    expect(after).toEqual({ state: 'ready', connection: 'connected', counts: { published: 1, pending: 2, failed: 2 } });
  });

  it('setting up and setup error pass through without a read', async () => {
    const t = seeded();
    t.statements.length = 0;
    expect(await twgStatus({ ...deps(t).d, migrated: () => Promise.resolve({ state: 'pending' }) })).toEqual({ state: 'setting_up' });
    expect(await twgStatus({ ...deps(t).d, migrated: () => Promise.resolve({ state: 'error', code: 'x' } as never) })).toEqual({ state: 'error', reason: 'setup' });
    expect(t.statements).toHaveLength(0);
  });

  it('is guarded site_admin: a non-admin gets not_found without any read; a site admin gets the counts with no Jira or Teamwork Graph call', async () => {
    const t = seeded();
    stub.deps = deps(t).d;
    const { RESOLVERS } = await import('./index');
    expect(RESOLVERS['twg.status']?.[GUARD]).toBe('site_admin');
    expect(RESOLVERS['twg.retryAll']?.[GUARD]).toBe('site_admin');
    t.statements.length = 0;
    expect(await RESOLVERS['twg.status']?.(adminReq)).toEqual({ ok: false, error: 'not_found' });
    expect(await RESOLVERS['twg.retryAll']?.(adminReq)).toEqual({ ok: false, error: 'not_found' });
    expect(t.statements).toHaveLength(0);
    stub.siteAdmin = true;
    expect(await RESOLVERS['twg.status']?.(adminReq)).toEqual({ state: 'ready', connection: 'connected', counts: { published: 2, pending: 2, failed: 2 } });
    expect(stub.jira).toEqual([]);
    expect(stub.graph).toEqual([]);
  });
});

describe('twg.retryAll (M4-08)', () => {
  it('enqueues exactly the pending and failed current versions, carrying IDs only, and marks them pending', async () => {
    const t = seeded();
    const { d, pushes, store } = deps(t);
    expect(await twgRetryAll(d)).toEqual({ ok: true, queued: 4 });
    expect(pushes).toEqual([['v-failed', 'v-nc', 'v-pending', 'v-unpub']]);
    for (const id of ['v-failed', 'v-nc', 'v-pending', 'v-unpub']) expect(statusOf(t, id)).toBe('pending');
    expect([statusOf(t, 'v-done-1'), statusOf(t, 'v-done-2'), statusOf(t, 'v-revived')]).toEqual(['failed', 'done', 'done']);
    expect(store.map.get(RETRY_ALL_KEY)).toEqual({ at: NOW, versionIds: ['v-failed', 'v-nc', 'v-pending', 'v-unpub'] });
  });

  it('through the resolver map, the queue messages carry only { versionId }, and nothing calls Jira or Teamwork Graph', async () => {
    const t = seeded();
    const { pushPublications } = await import('../consumers/twg-publish');
    stub.deps = deps(t, { push: (ids) => pushPublications(ids) }).d;
    stub.siteAdmin = true;
    const { RESOLVERS } = await import('./index');
    expect(await RESOLVERS['twg.retryAll']?.(adminReq)).toEqual({ ok: true, queued: 4 });
    expect(stub.pushed).toEqual([[{ body: { versionId: 'v-failed' } }, { body: { versionId: 'v-nc' } }, { body: { versionId: 'v-pending' } }, { body: { versionId: 'v-unpub' } }]]);
    expect(stub.jira).toEqual([]);
    expect(stub.graph).toEqual([]);
  });

  it('refuses when not connected: nothing is enqueued or changed', async () => {
    const t = seeded();
    const { d, pushes, store } = deps(t, { connected: false });
    t.statements.length = 0;
    expect(await twgRetryAll(d)).toEqual({ ok: false, error: 'not_connected' });
    expect(pushes).toEqual([]);
    expect(t.statements).toHaveLength(0);
    expect(store.map.has(RETRY_ALL_KEY)).toBe(false);
  });

  it('a second click while the first is queued enqueues nothing; past the window only still-due versions go again', async () => {
    const t = seeded();
    let now = NOW;
    const { d, pushes } = deps(t, { now: () => now });
    await twgRetryAll(d);
    now += 5_000;
    t.statements.length = 0;
    expect(await twgRetryAll(d)).toEqual({ ok: true, queued: 4 });
    expect(pushes).toHaveLength(1);
    expect(t.statements).toHaveLength(0);
    // The consumer published two of them meanwhile; past the window only the other two are due again.
    t.db.exec("UPDATE version SET twg_status = 'done', twg_reason = 'audience:k' WHERE id IN ('v-pending', 'v-nc')");
    now += RETRY_ALL_WINDOW_MS;
    expect(await twgRetryAll(d)).toEqual({ ok: true, queued: 2 });
    expect(pushes[1]).toEqual(['v-failed', 'v-unpub']);
  });

  it('refuses before migrations are ready', async () => {
    const t = seeded();
    const { d, pushes } = deps(t);
    expect(await twgRetryAll({ ...d, migrated: () => Promise.resolve({ state: 'pending' }) })).toEqual({ ok: false, error: 'setup' });
    expect(pushes).toEqual([]);
  });
});
