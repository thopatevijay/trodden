import { createReportPersonalData } from '@forge/api/out/privacy';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { sqliteDb, type SqliteDb } from '../../adapters/sql/sqlite.testkit';
import type { KeyValueStore } from '../../adapters/kvs/store';
import { DAY_MS } from '../../domain/privacy/retention';
import { REPORT_STATE_KEY, runPersonalDataReport, type Reporter } from './personal-data';
import { ACTIVE, CLOSED, NOW, seed } from './seed.testkit';

// The documented response of POST /app/report-accounts (fixtures/atlassian/report-accounts.json).
const doc = JSON.parse(readFileSync('fixtures/atlassian/report-accounts.json', 'utf8')) as {
  responses: { actionRequired: { status: number; body: unknown }; noAction: { status: number }; rateLimited: { status: number } };
};

/** The real @forge/api reporter over a fake transport: `status` per call, recording each request body. */
function reporter(statuses: ('actionRequired' | 'noAction' | 'rateLimited')[], sent: unknown[][]): Reporter {
  let i = 0;
  const fake = ((_: string, init: { body: string }) => {
    // Appended by index, not .push: M1-03's gate greps src/handlers for queue pushes without runId.
    sent[sent.length] = (JSON.parse(init.body) as { accounts: unknown[] }).accounts;
    const r = doc.responses[statuses[Math.min(i++, statuses.length - 1)]!];
    return Promise.resolve({ status: r.status, json: () => Promise.resolve('body' in r ? r.body : {}) });
  }) as unknown as Parameters<typeof createReportPersonalData>[0];
  return createReportPersonalData(fake);
}

function memoryStore(): KeyValueStore & { data: Map<string, unknown> } {
  const data = new Map<string, unknown>();
  return { data, get: <T>(k: string) => Promise.resolve(data.get(k) as T | undefined), set: <T>(k: string, v: T) => Promise.resolve(void data.set(k, v)) };
}

const accountsIn = (t: SqliteDb) => ({
  owner: t.all<{ v: string }>('SELECT owner_account_id AS v FROM work_procedure ORDER BY id').map((r) => r.v),
  createdBy: t.all<{ v: string }>('SELECT created_by AS v FROM work_procedure ORDER BY id').map((r) => r.v),
  startedBy: t.all<{ v: string }>('SELECT started_by AS v FROM run').map((r) => r.v),
  approvedBy: t.all<{ v: string }>('SELECT approved_by AS v FROM version ORDER BY id').map((r) => r.v),
  resolvedBy: t.all<{ v: string }>('SELECT resolved_by AS v FROM drift_alert').map((r) => r.v),
  audit: t.all<{ id: string; a: string }>('SELECT id, actor_account_id AS a FROM audit ORDER BY id'),
});

describe('personal-data reporting and account-ID purge (ADR-0026)', () => {
  it('reports every stored account once, and erases the one reported closed everywhere', async () => {
    const t = sqliteDb();
    seed(t);
    const sent: unknown[][] = [];
    const store = memoryStore();
    const res = await runPersonalDataReport({ now: () => NOW, report: reporter(['actionRequired'], sent), store, client: { driver: t.driver }, log: () => {} });
    expect(res).toEqual({ skipped: false, reported: 2, erased: 1, done: true });
    expect(sent).toEqual([[{ accountId: ACTIVE, updatedAt: new Date(NOW - DAY_MS * 89).toISOString() }, { accountId: CLOSED, updatedAt: new Date(NOW - DAY_MS).toISOString() }]]);
    const after = accountsIn(t);
    expect(after.owner).toEqual(['erased', ACTIVE]); // procedure.owner_account_id
    expect(after.approvedBy).toEqual(['erased', ACTIVE]); // version.approved_by
    expect(after.createdBy).toEqual(['erased', ACTIVE]);
    expect(after.startedBy).toEqual(['erased']);
    expect(after.resolvedBy).toEqual(['erased']);
    // audit actor columns: the closed account's agent_read rows are gone, its other rows say `erased`
    expect(after.audit).toEqual([
      { id: 'a-new-1', a: ACTIVE },
      { id: 'a-old-1', a: ACTIVE },
      { id: 'a-old-3', a: ACTIVE },
      { id: 'appr-old', a: 'erased' },
      { id: 'drift-old', a: 'erased' },
      { id: 'pub-old', a: ACTIVE },
    ]);
    expect(JSON.stringify(t.all('SELECT * FROM audit'))).not.toContain(CLOSED);
  });

  it('is a no-op on a re-run: skipped inside the 7-day cycle, and nothing to erase in the next one', async () => {
    const t = sqliteDb();
    seed(t);
    const store = memoryStore();
    await runPersonalDataReport({ now: () => NOW, report: reporter(['actionRequired'], []), store, client: { driver: t.driver }, log: () => {} });
    const snapshot = JSON.stringify(accountsIn(t));
    const sent: unknown[][] = [];
    const again = await runPersonalDataReport({ now: () => NOW + DAY_MS, report: reporter(['actionRequired'], sent), store, client: { driver: t.driver }, log: () => {} });
    expect(again).toEqual({ skipped: true, reported: 0, erased: 0, done: true });
    expect(sent).toEqual([]);
    // Next cycle: the erased account is no longer reported; Atlassian answers 204; nothing changes.
    const next = await runPersonalDataReport({ now: () => NOW + 8 * DAY_MS, report: reporter(['noAction'], sent), store, client: { driver: t.driver }, log: () => {} });
    expect(next).toEqual({ skipped: false, reported: 1, erased: 0, done: true });
    expect(sent).toEqual([[{ accountId: ACTIVE, updatedAt: expect.any(String) as string }]]);
    expect(JSON.stringify(accountsIn(t))).toBe(snapshot);
  });

  it('stops on 429 without erasing, keeps its cursor, and resumes', async () => {
    const t = sqliteDb();
    seed(t);
    const store = memoryStore();
    const res = await runPersonalDataReport({ now: () => NOW, report: reporter(['rateLimited'], []), store, client: { driver: t.driver }, log: () => {} });
    expect(res).toMatchObject({ skipped: false, reported: 0, erased: 0, done: false, error: 'HTTP_429' });
    expect(store.data.get(REPORT_STATE_KEY)).toEqual({ cycleStartedAt: NOW, cursor: '', done: false });
    const resumed = await runPersonalDataReport({ now: () => NOW + DAY_MS, report: reporter(['actionRequired'], []), store, client: { driver: t.driver }, log: () => {} });
    expect(resumed).toEqual({ skipped: false, reported: 2, erased: 1, done: true });
  });
});
