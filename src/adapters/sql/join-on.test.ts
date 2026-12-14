import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { query, SqlError } from './client';
import { PANEL_SQL } from './panel';
import { hasSubqueryInJoinOn, sqliteDb } from './sqlite.testkit';
import { SQL } from './versions';

/** BL-01 7691606098: Forge SQL rejects a correlated subquery inside `JOIN … ON` (ER_UNKNOWN_ERROR, live 2026-12-14). */
describe('no subquery inside JOIN … ON', () => {
  const correlated =
    'SELECT p.id, v.n FROM work_procedure p LEFT JOIN version v ON v.procedure_id = p.id AND v.n = (SELECT MAX(n) FROM version WHERE procedure_id = p.id) WHERE p.project_id = ?';

  it('flags the live-rejected shape, and passes a derived table, a WHERE subquery and a select-list subquery', () => {
    expect(hasSubqueryInJoinOn(correlated)).toBe(true);
    expect(hasSubqueryInJoinOn('SELECT a.id FROM drift_alert a JOIN work_procedure p ON p.id = a.procedure_id AND p.id IN (SELECT procedure_id FROM version)')).toBe(true);
    expect(hasSubqueryInJoinOn(SQL.procedures)).toBe(false);
    expect(hasSubqueryInJoinOn(SQL.approved)).toBe(false);
    expect(hasSubqueryInJoinOn(PANEL_SQL.procedure)).toBe(false);
    expect(hasSubqueryInJoinOn('SELECT p.id, (SELECT COUNT(*) FROM version v WHERE v.procedure_id = p.id) AS c FROM work_procedure p')).toBe(false);
  });

  it('the SQLite test engine refuses it the way Forge SQL does', async () => {
    const db = sqliteDb();
    const err = await query(correlated, ['10000'], { driver: db.driver }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(SqlError);
    expect((err as SqlError).code).toBe('ER_UNKNOWN_ERROR');
  });

  it('no product statement in src/ has a subquery inside JOIN … ON', () => {
    const files = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(join(dir, e.name)) : [join(dir, e.name)]));
    const literals = (text: string): string[] => text.match(/'[^'\n]*'|"[^"\n]*"|`[^`]*`/g) ?? [];
    const offenders = files('src').filter((f) => f.endsWith('.ts') && !f.endsWith('.test.ts') && !f.endsWith('.testkit.ts') && literals(readFileSync(f, 'utf8')).some(hasSubqueryInJoinOn));
    expect(offenders).toEqual([]);
  });
});
