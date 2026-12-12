import { describe, expect, it, vi } from 'vitest';

vi.mock('@forge/sql', () => ({ sql: {}, migrationRunner: {} }));
const { AuditDataError, INSERT_AUDIT, appendAudit } = await import('./audit');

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
    expect(Object.keys(mod).sort()).toEqual(['AuditDataError', 'INSERT_AUDIT', 'appendAudit']);
  });
});
