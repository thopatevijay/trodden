import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { query, SqlError, sqlLimit } from './client';
import { sqliteDb } from './sqlite.testkit';

/** BL-01 7687749739: Forge SQL rejects a bound `LIMIT ?` (ER_WRONG_ARGUMENTS, live 2026-12-14). */
describe('LIMIT is never bound', () => {
  it('sqlLimit inlines only a whole number in 1…max', () => {
    expect(sqlLimit(500, 500)).toBe('LIMIT 500');
    for (const bad of [0, -1, 501, 1.5, Number.NaN, Number.POSITIVE_INFINITY]) expect(() => sqlLimit(bad, 500)).toThrow(RangeError);
  });

  it('the SQLite test engine refuses a bound LIMIT the way Forge SQL does', async () => {
    const db = sqliteDb();
    const err = await query('SELECT id FROM audit LIMIT ?', [5], { driver: db.driver }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(SqlError);
    expect((err as SqlError).code).toBe('ER_WRONG_ARGUMENTS');
    expect(await query(`SELECT id FROM audit ${sqlLimit(5, 10)}`, [], { driver: db.driver })).toEqual([]);
  });

  it('no product statement in src/ binds a LIMIT', () => {
    const files = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(join(dir, e.name)) : [join(dir, e.name)]));
    const offenders = files('src').filter((f) => f.endsWith('.ts') && !f.endsWith('.test.ts') && !f.endsWith('.testkit.ts') && /\bLIMIT\s+\?/i.test(readFileSync(f, 'utf8')));
    expect(offenders).toEqual([]);
  });
});
