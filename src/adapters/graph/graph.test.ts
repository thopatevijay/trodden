import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { applyConnectionChange, connectionChangeOf, CONNECTION_KEY, getConnectionId } from './connection';
import { classify, documentObject, upsertDocument, type GraphApi } from '.';
import type { KeyValueStore } from '../kvs/store';

vi.mock('@forge/teamwork-graph', () => ({ graph: {} }));
vi.mock('@forge/kvs', () => ({ kvs: {} }));

/** The M0-06 recordings (`fixtures/teamwork-graph/`). */
const file = (name: string): { result: { response?: unknown; events?: { payload: unknown }[] } } => JSON.parse(readFileSync(`fixtures/teamwork-graph/${name}`, 'utf8')) as never;
const response = (name: string): unknown => file(name).result.response;

describe('classify, on every recorded Teamwork Graph response shape', () => {
  it.each([
    ['G1-setObjects-user.json', 'ok'],
    ['G2-setObjects-usn2.json', 'ok'],
    ['G7-deleteObjectsByExternalId.json', 'ok'],
    ['G7-delete-unknown-id.json', 'ok'],
    ['G8-no-connection-empty-id.json', 'not_connected'],
    ['G8-no-connection-made-up-id.json', 'not_connected'],
    ['G8-after-disconnect-old-id.json', 'not_connected'],
    ['G8-after-disconnect-delete.json', 'not_connected'],
    ['G3-container-project.json', 'failed'],
  ])('%s → %s', (name, kind) => {
    expect(classify(response(name)).kind).toBe(kind);
  });
  it('429 and 5xx are retried; other statuses fail with a code', () => {
    expect(classify({ success: false, originalError: { status: 429 } })).toEqual({ kind: 'retry', retryAfterSec: 30, code: 'twg_429' });
    expect(classify({ success: false, originalError: { status: 502 } })).toMatchObject({ kind: 'retry', code: 'twg_502' });
    expect(classify({ success: false, originalError: { status: 403 } })).toEqual({ kind: 'failed', code: 'twg_403' });
    expect(classify({ success: true, results: { accepted: [], rejected: [{}] } })).toEqual({ kind: 'failed', code: 'twg_rejected' });
  });
});

describe('upsertDocument', () => {
  const doc = { externalId: 'proc-1', displayName: 'Refund (v1)', description: 'd', text: '# Refund (v1)', version: 1 };
  const meta = { url: 'https://example.atlassian.net/browse/TROD', sequence: 5, createdAt: '2026-12-12T00:00:00.000Z', updatedAt: '2026-12-14T00:00:00.000Z' };
  it('builds the object shape M0-06 wrote (G1): USER principals, markdown content', () => {
    const recorded = (file('G1-setObjects-user.json').result as unknown as { request: { objects: Record<string, unknown>[] } }).request.objects[0];
    const built = documentObject(doc, [{ type: 'USER', atlassianAccountId: 'acc-owner' }], meta);
    expect(Object.keys(built).sort()).toEqual(Object.keys(recorded ?? {}).sort());
    expect(built.permissions).toEqual(recorded?.permissions);
  });
  it('with no connection, makes no call', async () => {
    const setObjects = vi.fn();
    const api: GraphApi = { setObjects, deleteObjectsByExternalId: vi.fn() };
    expect(await upsertDocument(api, null, doc, [], meta)).toEqual({ kind: 'not_connected' });
    expect(setObjects).not.toHaveBeenCalled();
  });
  it('times out (the recorded not-connected call took 7.6 s) as a retry', async () => {
    const api: GraphApi = { setObjects: () => new Promise(() => undefined), deleteObjectsByExternalId: vi.fn() };
    expect(await upsertDocument(api, 'connection-01', doc, [], meta, 5)).toEqual({ kind: 'retry', retryAfterSec: 30, code: 'twg_timeout' });
  });
  it('a thrown SDK error is a failure, never an exception', async () => {
    const api: GraphApi = { setObjects: () => Promise.reject(new Error('boom')), deleteObjectsByExternalId: vi.fn() };
    expect(await upsertDocument(api, 'connection-01', doc, [], meta)).toEqual({ kind: 'failed', code: 'twg_error' });
  });
});

describe('connection (onConnectionChange, recorded payloads)', () => {
  const m = new Map<string, unknown>();
  const store: KeyValueStore = { get: <T>(k: string) => Promise.resolve(m.get(k) as T | undefined), set: <T>(k: string, v: T) => Promise.resolve(void m.set(k, v)) };
  const created = connectionChangeOf(file('connection-change.created.json').result.events?.[0]?.payload);
  const deleted = connectionChangeOf(file('connection-change.deleted.json').result.events?.[0]?.payload);
  it('parses CREATED and DELETED', () => {
    expect(created).toEqual({ action: 'CREATED', connectionId: 'connection-01' });
    expect(deleted).toEqual({ action: 'DELETED', connectionId: 'connection-01' });
    expect(connectionChangeOf({ action: 'UPDATED', connectionId: 'x' })).toBeNull();
  });
  it('stores the ID on CREATED, ignores a DELETED for another ID, and clears it on its own DELETED', async () => {
    if (created === null || deleted === null) throw new Error('fixture');
    expect(await getConnectionId(store)).toBeNull();
    await applyConnectionChange(created, 1, store);
    expect(await getConnectionId(store)).toBe('connection-01');
    expect(await applyConnectionChange({ action: 'DELETED', connectionId: 'other' }, 2, store)).toBe('connection-01');
    await applyConnectionChange(deleted, 3, store);
    expect(await getConnectionId(store)).toBeNull();
    expect(m.get(CONNECTION_KEY)).toEqual({ connectionId: null, at: 3 });
  });
});
