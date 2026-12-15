import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { CONNECTION_KEY, getConnectionId } from '../../adapters/graph/connection';
import type { KeyValueStore } from '../../adapters/kvs/store';
import { sqliteDb } from '../../adapters/sql/sqlite.testkit';
import { connectionChanged } from './twg-connection';

vi.mock('@forge/events', () => ({ Queue: class {} }));
vi.mock('@forge/api', () => ({ default: {}, assumeTrustedRoute: (p: string) => p }));
vi.mock('@forge/sql', () => ({ sql: {}, migrationRunner: {} }));
vi.mock('@forge/kvs', () => ({ kvs: {} }));
vi.mock('@forge/teamwork-graph', () => ({ graph: {} }));

/** The recorded `onConnectionChange` payloads (M0-06). */
const payload = (name: string): unknown => (JSON.parse(readFileSync(`fixtures/teamwork-graph/${name}`, 'utf8')) as { result: { events: { payload: unknown }[] } }).result.events[0]?.payload;

function world() {
  const sql = sqliteDb();
  const m = new Map<string, unknown>();
  const store: KeyValueStore = { get: <T>(k: string) => Promise.resolve(m.get(k) as T | undefined), set: <T>(k: string, v: T) => Promise.resolve(void m.set(k, v)) };
  const add = (proc: string, n: number, status: string, reason: string | null) => {
    sql.db.prepare("INSERT OR IGNORE INTO work_procedure (id, project_id, issue_type_id, created_by, created_at) VALUES (?, '10214', ?, 'acc-1', 1)").run(proc, proc);
    sql.db.prepare("INSERT INTO version (id, procedure_id, n, steps_json, approved_by, approved_at, from_cases, base_n, twg_status, twg_reason) VALUES (?, ?, ?, '{}', 'acc-1', ?, 60, 0, ?, ?)").run(`${proc}-v${n}`, proc, n, n, status, reason);
  };
  add('a', 1, 'not_published', 'not_connected');
  add('b', 1, 'pending', null);
  add('b', 2, 'done', 'audience:k');
  add('c', 1, 'not_published', 'unpublishable:anyone:k');
  const pushed: string[][] = [];
  return { sql, store, m, pushed, deps: { store, client: { driver: sql.driver }, push: (ids: readonly string[]) => Promise.resolve(void pushed.push([...ids])), now: () => 7, log: () => undefined } };
}

describe('onConnectionChange (recorded payloads)', () => {
  it('CREATED stores the connection ID and enqueues current versions that are not published', async () => {
    const w = world();
    expect(await connectionChanged(payload('connection-change.created.json'), w.deps)).toBe('stored');
    expect(await getConnectionId(w.store)).toBe('connection-01');
    expect(w.pushed).toEqual([['a-v1']]);
  });
  it('DELETED clears it and enqueues nothing', async () => {
    const w = world();
    await connectionChanged(payload('connection-change.created.json'), w.deps);
    expect(await connectionChanged(payload('connection-change.deleted.json'), w.deps)).toBe('cleared');
    expect(await getConnectionId(w.store)).toBeNull();
    expect(w.m.get(CONNECTION_KEY)).toEqual({ connectionId: null, at: 7 });
    expect(w.pushed).toHaveLength(1);
  });
  it('anything else is ignored', async () => {
    const w = world();
    expect(await connectionChanged({ action: 'SOMETHING' }, w.deps)).toBe('ignored');
    expect(w.m.size).toBe(0);
  });
});
