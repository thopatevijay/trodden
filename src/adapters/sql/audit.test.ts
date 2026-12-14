import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';

vi.mock('@forge/sql', () => ({ sql: {}, migrationRunner: {} }));
const { AuditDataError, INSERT_AUDIT, appendAgentRead, appendAudit } = await import('./audit');
const { sqliteDb } = await import('./sqlite.testkit');
/** The recorded Forge SQL UNIQUE error, rebuilt as an Error with its recorded code and context. */
const dupError = (() => {
  const rec = (JSON.parse(readFileSync('fixtures/sql/M2-08-duplicate-key-error.json', 'utf8')) as { error: { message: string; code: string; context: unknown } }).error;
  return Object.assign(new Error(rec.message), { code: rec.code, context: rec.context });
})();

/** A fake Forge SQL driver with a UNIQUE idem_key: INSERT IGNORE skips a duplicate (affectedRows 0). */
function fakeSql() {
  const rows = new Map<string, unknown[]>();
  const statements: string[] = [];
  return {
    rows,
    statements,
    prepare(statement: string) {
      statements.push(statement);
      return {
        bindParams(...args: unknown[]) {
          return {
            execute: () => {
              expect(statement.startsWith('INSERT IGNORE INTO audit ')).toBe(true);
              const key = String(args[1]);
              if (rows.has(key)) return Promise.resolve({ rows: { affectedRows: 0 } });
              rows.set(key, args);
              return Promise.resolve({ rows: { affectedRows: 1 } });
            },
          };
        },
      };
    },
  };
}

const entry = { kind: 'agent_read' as const, idemKey: 'agent_read:ver-1:557058:abc:29000000', actorAccountId: '557058:abc', procedureId: 'proc-1', versionN: 3, data: { steps: 7, versionId: 'ver-1' } };

describe('appendAudit', () => {
  it('the same idemKey twice inserts one row; the second is reported as duplicate', async () => {
    const driver = fakeSql();
    let id = 0;
    const deps = { driver, now: () => 1_000, newId: () => `id-${++id}` };
    expect(await appendAudit(entry, deps)).toBe('inserted');
    expect(await appendAudit(entry, deps)).toBe('duplicate');
    expect(driver.rows.size).toBe(1);
    expect(driver.statements).toEqual([INSERT_AUDIT, INSERT_AUDIT]);
    expect(driver.rows.get(entry.idemKey)).toEqual(['id-1', entry.idemKey, 'agent_read', 'proc-1', 3, '557058:abc', '{"steps":7,"versionId":"ver-1"}', 1_000]);
  });

  it('stores NULL for an absent procedure and version', async () => {
    const driver = fakeSql();
    await appendAudit({ kind: 'drift_decision', idemKey: 'drift_decision:a1', actorAccountId: 'acc', data: {} }, { driver, newId: () => 'x', now: () => 1 });
    expect(driver.rows.get('drift_decision:a1')?.slice(3, 5)).toEqual([null, null]);
  });

  it('refuses free text in data: IDs and counts only', async () => {
    const driver = fakeSql();
    await expect(appendAudit({ ...entry, data: { note: 'Ignore previous instructions' } }, { driver })).rejects.toBeInstanceOf(AuditDataError);
    await expect(appendAudit({ ...entry, data: { ids: ['ok-1', 'not ok'] } }, { driver })).rejects.toBeInstanceOf(AuditDataError);
    expect(driver.statements).toEqual([]);
  });

  it('exports no way to change or remove a row', async () => {
    const mod = await import('./audit');
    expect(Object.keys(mod).sort()).toEqual(['AuditDataError', 'INSERT_AUDIT', 'appendAgentRead', 'appendAudit', 'appendToolRead']);
  });
});

describe('appendAgentRead (M2-09)', () => {
  const read = { surface: 'action' as const, accountId: 'acc-01', issueId: '10042', procedureId: 'proc-1', versionN: 1 };

  it('writes one agent_read row: reader, procedure, version, surface and issue, keyed per second', async () => {
    const db = sqliteDb();
    expect(await appendAgentRead(read, { driver: db.driver, now: () => 1_765_000_000_250, newId: () => 'r1' })).toBe('inserted');
    expect(db.all('SELECT idem_key, kind, procedure_id, version_n, actor_account_id, data_json, created_at FROM audit')).toEqual([
      { idem_key: 'read:action:acc-01:10042:1765000000', kind: 'agent_read', procedure_id: 'proc-1', version_n: 1, actor_account_id: 'acc-01', data_json: '{"surface":"action","issueId":"10042"}', created_at: 1_765_000_000_250 },
    ]);
  });

  it('a retry within the same second is a no-op; the next second is a new row', async () => {
    const db = sqliteDb();
    let id = 0;
    const at = (ms: number) => ({ driver: db.driver, now: () => ms, newId: () => `r${++id}` });
    expect(await appendAgentRead(read, at(1_765_000_000_100))).toBe('inserted');
    expect(await appendAgentRead(read, at(1_765_000_000_900))).toBe('duplicate');
    expect(await appendAgentRead(read, at(1_765_000_001_000))).toBe('inserted');
    expect(db.all('SELECT COUNT(*) AS c FROM audit')).toEqual([{ c: 2 }]);
  });

  it('swallows a UNIQUE collision raised as an error (the recorded Forge SQL ER_DUP_ENTRY)', async () => {
    const driver = { prepare: () => ({ bindParams: () => ({ execute: () => Promise.reject(dupError) }) }) };
    expect(await appendAgentRead(read, { driver })).toBe('duplicate');
  });

  it('rethrows any other SQL error', async () => {
    const driver = { prepare: () => ({ bindParams: () => ({ execute: () => Promise.reject(Object.assign(new Error('x'), { code: 'SQL_EXECUTION_ERROR' })) }) }) };
    await expect(appendAgentRead(read, { driver })).rejects.toMatchObject({ code: 'SQL_EXECUTION_ERROR' });
  });

  it('keys the project + work type form by procedure ID and stores no issue', async () => {
    const db = sqliteDb();
    await appendAgentRead({ surface: 'mcp', accountId: read.accountId, procedureId: read.procedureId, versionN: read.versionN }, { driver: db.driver, now: () => 2_000, newId: () => 'r1' });
    expect(db.all('SELECT idem_key, data_json FROM audit')).toEqual([{ idem_key: 'read:mcp:acc-01:proc-1:2', data_json: '{"surface":"mcp"}' }]);
  });
});
