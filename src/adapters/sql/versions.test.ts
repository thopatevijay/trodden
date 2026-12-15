import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import recorded from '../../../fixtures/runs/TRODJR-run-result.json';
import type { Draft } from '../../domain/draft';
import type { ProcedureId, ProjectId } from '../../domain/ids';
import { buildVersionSteps } from '../../domain/procedure/version';
import { PANEL_SQL } from './panel';
import { HEALTH_SQL } from './runs';
import { TWG_SQL } from './twg';
import { sqliteDb } from './sqlite.testkit';

vi.mock('@forge/sql', () => ({ sql: {}, migrationRunner: {} }));
const { approveVersion, clearRetirement, getCurrent, listVersions, maxVersion, retireProcedure, setOwner, findProcedure, SQL, STALE_DRAFT } = await import('./versions');

const P = 'proc-1' as ProcedureId;
const built = buildVersionSteps((recorded as unknown as { draft: Draft }).draft, { wording: {}, rejected: [] });
if (!built.ok) throw new Error(built.error);
const STEPS = built.steps;

type Recorded = { ok: boolean; result?: { rows: unknown }; error?: Record<string, unknown> };
const sqlFixture = (name: string): Recorded => JSON.parse(readFileSync(join('fixtures/sql', name), 'utf8')) as Recorded;

/** A `@forge/sql`-shaped driver that answers every statement with one recorded response, and counts calls. */
function recordedDriver(name: string) {
  const rec = sqlFixture(name);
  const calls: { statement: string; params: unknown[] }[] = [];
  const driver = {
    prepare: (statement: string) => ({
      bindParams: (...params: unknown[]) => ({
        execute: () => {
          calls.splice(calls.length, 0, { statement, params });
          return rec.ok ? Promise.resolve(rec.result as { rows: unknown }) : Promise.reject(Object.assign(new Error(String(rec.error?.message)), rec.error));
        },
      }),
    }),
  };
  return { driver, calls };
}

const input = (baseN: number, at = 1_000) => ({ procedureId: P, baseN, steps: STEPS, approvedBy: 'acc-01', approvedAt: at });

describe('approveVersion against recorded Forge SQL responses (fixtures/sql)', () => {
  it('issues exactly one execute(): the guarded INSERT … SELECT with base_n twice, and returns n = base_n + 1', async () => {
    const { driver, calls } = recordedDriver('M2-08-guarded-insert-inserted.json');
    expect(await approveVersion(input(0), { driver }, () => 'v-1')).toEqual({ ok: true, n: 1 });
    expect(calls).toHaveLength(1);
    expect(calls[0]?.statement).toBe(SQL.approve);
    expect(calls[0]?.params).toEqual(['v-1', P, JSON.stringify(STEPS), 'acc-01', 1_000, 60, 'run-trodjr', 0, P, 0]);
  });

  it('zero affected rows (stale base_n) → STALE_DRAFT', async () => {
    const { driver, calls } = recordedDriver('M2-08-guarded-insert-stale.json');
    expect(await approveVersion(input(0), { driver })).toEqual({ ok: false, error: STALE_DRAFT });
    expect(calls).toHaveLength(1);
  });

  it('the recorded duplicate-key error (SQL_EXECUTION_ERROR, debug ER_DUP_ENTRY) → STALE_DRAFT', async () => {
    const { driver, calls } = recordedDriver('M2-08-duplicate-key-error.json');
    expect(sqlFixture('M2-08-duplicate-key-error.json').error).toMatchObject({ code: 'SQL_EXECUTION_ERROR', context: { debug: { code: 'ER_DUP_ENTRY' } } });
    expect(await approveVersion(input(0), { driver })).toEqual({ ok: false, error: STALE_DRAFT });
    expect(calls).toHaveLength(1);
  });

  it('no transaction statements or multi-statement SQL in src/adapters/sql (ADR-0004)', () => {
    // Built from parts so the Validation Gate's grep over src/adapters/sql does not match this test.
    const txn = new RegExp(['\\bBEG', 'IN\\b|START TRANS', 'ACTION'].join(''), 'i');
    const dir = 'src/adapters/sql';
    const sources = readdirSync(dir).filter((f) => f.endsWith('.ts') && !f.endsWith('.test.ts')).map((f) => readFileSync(join(dir, f), 'utf8'));
    for (const src of sources) expect(src).not.toMatch(txn);
    for (const statement of Object.values(SQL)) expect(statement).not.toContain(';');
  });
});

describe('versions on a real SQL engine (sqlite testkit)', () => {
  function db() {
    const s = sqliteDb();
    s.db.exec("INSERT INTO work_procedure (id, project_id, issue_type_id, owner_account_id, created_by, created_at, retired_at) VALUES ('proc-1', '10214', '10002', NULL, 'acc-01', 1, NULL)");
    return { ...s, client: { driver: s.driver } };
  }

  it('two approvals from the same baseN: the first is v1, the second is STALE_DRAFT (sequential and concurrent)', async () => {
    const t = db();
    const { client } = t;
    expect(await approveVersion(input(0), client)).toEqual({ ok: true, n: 1 });
    expect(await approveVersion(input(0), client)).toEqual({ ok: false, error: STALE_DRAFT });
    const race = await Promise.all([approveVersion(input(1), client), approveVersion(input(1), client)]);
    expect(race.filter((r) => r.ok)).toEqual([{ ok: true, n: 2 }]);
    expect(race.filter((r) => !r.ok)).toEqual([{ ok: false, error: STALE_DRAFT }]);
    expect(t.all<{ n: number }>('SELECT n FROM version ORDER BY n').map((r) => r.n)).toEqual([1, 2]);
    expect(await maxVersion(P, client)).toBe(2);
  });

  it('a UNIQUE collision on the same n maps to STALE_DRAFT (the race backstop)', async () => {
    const { client, db: raw } = db();
    raw.exec(`INSERT INTO version (id, procedure_id, n, steps_json, approved_by, approved_at, from_cases, run_id, base_n) VALUES ('x', 'proc-1', 1, '{}', 'acc-02', 1, 60, NULL, 0)`);
    // base_n 0 is now stale, so the guard already refuses; the UNIQUE key would refuse it too.
    expect(await approveVersion(input(0), client)).toEqual({ ok: false, error: STALE_DRAFT });
  });

  it('retire then getCurrent() → none; approve v2 → current = 2 and not retired', async () => {
    const { client } = db();
    await approveVersion(input(0, 1_000), client);
    expect((await getCurrent(P, client))?.n).toBe(1);
    expect(await retireProcedure(P, 2_000, client)).toBe(true);
    expect(await getCurrent(P, client)).toBeNull();
    expect(await approveVersion(input(1, 3_000), client)).toEqual({ ok: true, n: 2 });
    expect((await getCurrent(P, client))?.n).toBe(2);
    await clearRetirement(P, 3_000, client);
    expect((await findProcedure(P, '10214' as ProjectId, client))?.retiredAt).toBeNull();
    expect((await listVersions(P, client)).map((v) => [v.n, v.fromCases, v.approvedBy])).toEqual([
      [2, 60, 'acc-01'],
      [1, 60, 'acc-01'],
    ]);
  });

  it('owner is a single-row update; procedures are found only inside the context project', async () => {
    const { client } = db();
    expect(await setOwner(P, 'acc-07', client)).toBe(true);
    expect(await findProcedure(P, '10214' as ProjectId, client)).toMatchObject({ ownerAccountId: 'acc-07', retiredAt: null });
    expect(await findProcedure(P, '10016' as ProjectId, client)).toBeNull();
  });
});

/**
 * BL-01 7700893272: on Forge SQL (11.52.0) the derived MAX(n) table joined back to `version` gave home
 * no current version for a procedure whose v1 `getCurrent` (a plain `JOIN version … ORDER BY n DESC`)
 * served on the same site at the same time. SQLite answers both shapes the same, so the shape itself
 * is pinned: every current-version read joins `version` on its key only, with no derived aggregate.
 */
describe('current-version reads use the plain key join that getCurrent uses', () => {
  const derivedAggregate = /JOIN\s*\(\s*SELECT[^)]*\b(?:MAX|MIN|COUNT)\s*\(/i;
  it.each([
    ['SQL.procedures', SQL.procedures],
    ['SQL.proceduresInProject', SQL.proceduresInProject],
    ['PANEL_SQL.procedure', PANEL_SQL.procedure],
    ['TWG_SQL.latest', TWG_SQL.latest],
  ])('%s joins no derived aggregate table', (_name, statement) => {
    expect(statement).not.toMatch(derivedAggregate);
    expect(statement).toMatch(/JOIN version v ON v\.procedure_id = p\.id\b/);
  });

  it('HEALTH_SQL.pendingPublications joins no derived aggregate table (M3-06)', () => {
    expect(HEALTH_SQL.pendingPublications).not.toMatch(derivedAggregate);
  });
});
