import { describe, expect, it } from 'vitest';
import type { IssueTypeId, ProjectId } from '../../domain/ids';
import { panelProcedure } from './panel';
import { sqliteDb } from './sqlite.testkit';

const STEPS = (n: number) => JSON.stringify({ steps: [], branches: [], n });

describe('panelProcedure on a real SQL engine (the statement Forge SQL accepts)', () => {
  it('returns the newest version and its open drift count; one statement', async () => {
    const db = sqliteDb();
    db.db.exec("INSERT INTO work_procedure VALUES ('p1', '10000', '10001', NULL, 'acc-01', 1, NULL)");
    db.db.exec(`INSERT INTO version (id, procedure_id, n, steps_json, approved_by, approved_at, from_cases, run_id, base_n) VALUES ('v1', 'p1', 1, '${STEPS(1)}', 'acc-01', 10, 50, NULL, 0), ('v2', 'p1', 2, '${STEPS(2)}', 'acc-01', 20, 50, NULL, 1)`);
    db.db.exec("INSERT INTO drift_alert VALUES ('a1', 'p1', 2, 'skip:x', 30, 3, 10, NULL, NULL, NULL, 30), ('a2', 'p1', 1, 'skip:x', 15, 3, 10, NULL, NULL, NULL, 15)");
    const r = await panelProcedure('10000' as ProjectId, '10001' as IssueTypeId, { driver: db.driver });
    expect(r).toEqual({ id: 'p1', current: { n: 2, steps: { steps: [], branches: [], n: 2 } }, retired: false, driftOpen: 1 });
    expect(db.statements).toHaveLength(1);
  });

  it('a procedure with no version yet: current null', async () => {
    const db = sqliteDb();
    db.db.exec("INSERT INTO work_procedure VALUES ('p1', '10000', '10001', NULL, 'acc-01', 1, NULL)");
    expect(await panelProcedure('10000' as ProjectId, '10001' as IssueTypeId, { driver: db.driver })).toEqual({ id: 'p1', current: null, retired: false, driftOpen: 0 });
  });
});
