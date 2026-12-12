import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';

vi.mock('@forge/sql', () => ({ sql: {}, migrationRunner: {} }));
const { codeOf, execute, query, SqlError } = await import('./client');

type Rows = { rows: unknown };
const driver = (result: () => Promise<Rows>) => {
  const bound: unknown[][] = [];
  const statements: string[] = [];
  return {
    bound,
    statements,
    prepare(q: string) {
      statements.push(q);
      return {
        bindParams(...args: unknown[]) {
          bound.push(args);
          return { execute: result };
        },
      };
    },
  };
};

describe('sql client', () => {
  it('prepares one statement, binds the parameters, and returns typed rows', async () => {
    const d = driver(() => Promise.resolve({ rows: [{ id: 'p1', n: 3 }] }));
    const rows = await query<{ id: string; n: number }>('SELECT id, n FROM version WHERE procedure_id = ?', ['p1'], { driver: d });
    expect(rows).toEqual([{ id: 'p1', n: 3 }]);
    expect(d.statements).toEqual(['SELECT id, n FROM version WHERE procedure_id = ?']);
    expect(d.bound).toEqual([['p1']]);
  });

  it('returns affected rows for writes, 0 when a guarded write did nothing', async () => {
    expect(await execute('INSERT INTO run_active SELECT ?', ['p1'], { driver: driver(() => Promise.resolve({ rows: { affectedRows: 1 } })) })).toEqual({ affectedRows: 1 });
    expect(await execute('INSERT INTO run_active SELECT ?', ['p1'], { driver: driver(() => Promise.resolve({ rows: { affectedRows: 0 } })) })).toEqual({ affectedRows: 0 });
  });

  it('maps the recorded Forge SQL duplicate-key error to ER_DUP_ENTRY (context.debug.code, not the generic code)', async () => {
    const rec = JSON.parse(readFileSync('fixtures/sql/M2-08-duplicate-key-error.json', 'utf8')) as { error: Record<string, unknown> };
    expect(rec.error.code).toBe('SQL_EXECUTION_ERROR');
    const failing = driver(() => Promise.reject(Object.assign(new Error(String(rec.error.message)), rec.error)));
    const err = await execute('INSERT INTO version (id) VALUES (?)', ['v-1'], { driver: failing }).catch((e: unknown) => e);
    expect(err).toMatchObject({ code: 'ER_DUP_ENTRY' });
    expect(codeOf({ code: 'SQL_EXECUTION_ERROR' })).toBe('SQL_EXECUTION_ERROR');
    expect(codeOf(new Error('x'))).toBe('UNKNOWN');
  });

  it('wraps errors as SqlError with the code and statement, never the bound values', async () => {
    const failing = driver(() => Promise.reject(Object.assign(new Error('Duplicate entry secret-value for key'), { code: 'ER_DUP_ENTRY' })));
    const err = await query('INSERT INTO audit (idem_key) VALUES (?)', ['secret-value'], { driver: failing }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(SqlError);
    expect(err).toMatchObject({ code: 'ER_DUP_ENTRY', statement: 'INSERT INTO audit (idem_key) VALUES (?)' });
    expect(JSON.stringify(err) + String((err as Error).message)).not.toContain('secret-value');
  });

  it('times out with SqlError TIMEOUT', async () => {
    const hanging = driver(() => new Promise<Rows>(() => undefined));
    await expect(query('SELECT 1', [], { driver: hanging, timeoutMs: 10 })).rejects.toMatchObject({ code: 'TIMEOUT', statement: 'SELECT 1' });
  });

  it('uses UNKNOWN when the error has no code', async () => {
    await expect(query('SELECT 1', [], { driver: driver(() => Promise.reject(new Error('boom'))) })).rejects.toMatchObject({ code: 'UNKNOWN' });
  });
});
