import { describe, expect, it } from 'vitest';
import { sqliteDb } from '../../adapters/sql/sqlite.testkit';
import { runRetention } from './daily-retention';
import { NOW, seed } from './seed.testkit';

const ids = (t: ReturnType<typeof sqliteDb>, table: string) => t.all<{ id: string }>(`SELECT id FROM ${table} ORDER BY id`).map((r) => r.id);

describe('daily retention (ADR-0026, 90 days)', () => {
  it('deletes only agent_read rows older than 90 days, in batches, and keeps everything else', async () => {
    const t = sqliteDb();
    seed(t);
    const logs: string[] = [];
    const res = await runRetention({ now: () => NOW, client: { driver: t.driver }, batch: 2, log: (l) => void (logs[logs.length] = l) });
    expect(res).toEqual({ deleted: 3, batches: 2, done: true });
    expect(ids(t, 'audit')).toEqual(['a-new-1', 'a-new-2', 'appr-old', 'drift-old', 'pub-old']);
    expect(ids(t, 'version')).toEqual(['v-1', 'v-2']);
    expect(ids(t, 'drift_alert')).toEqual(['d-1']);
    expect(JSON.parse(logs[0]!)).toMatchObject({ event: 'retention', deleted: 3, done: true });
  });

  it('is idempotent: a second run deletes nothing', async () => {
    const t = sqliteDb();
    seed(t);
    await runRetention({ now: () => NOW, client: { driver: t.driver }, log: () => {} });
    const before = t.all('SELECT * FROM audit ORDER BY id');
    const again = await runRetention({ now: () => NOW, client: { driver: t.driver }, log: () => {} });
    expect(again).toEqual({ deleted: 0, batches: 1, done: true });
    expect(t.all('SELECT * FROM audit ORDER BY id')).toEqual(before);
  });

  it('stops at its time budget and leaves the rest for the next day', async () => {
    const t = sqliteDb();
    seed(t);
    let clock = NOW;
    const res = await runRetention({ now: () => (clock += 30_000), client: { driver: t.driver }, batch: 1, budgetMs: 40_000, log: () => {} });
    expect(res.done).toBe(false);
    expect(res.deleted).toBeLessThan(3);
  });
});
