import { describe, expect, it, vi } from 'vitest';
import { replay } from '../../domain/conformance';
import { buildDraft } from '../../domain/discovery/draft';
import type { FieldId, IssueTypeId, ProcedureId, ProjectId, RunId } from '../../domain/ids';
import { buildVersionSteps, type VersionSteps } from '../../domain/procedure/version';
import { groundTruthEventLog, type SampleIds } from '../../domain/sample/event-log';
import { refundGroundTruth, type GroundTruthCase } from '../../domain/sample/refund-ground-truth';
import { evaluateAfterCheck } from '../../handlers/consumers/drift-evaluate';
import { insertCheck } from './checks';
import { decisionsFor, findAlert, insertAlert, openAlerts, openCounts, resolveAlert, SQL } from './drift';
import { sqliteDb } from './sqlite.testkit';
import { approveVersion } from './versions';

vi.mock('@forge/kvs', () => ({ kvs: {} }));

const IDS: SampleIds = {
  projectId: '10300' as ProjectId,
  issueTypeId: '10206' as IssueTypeId,
  statusIds: { received: '10401', check: '10402', financeApproval: '10403', legalCheck: '10404', issueRefund: '10405', done: '10001' } as unknown as SampleIds['statusIds'],
  amountFieldId: 'customfield_10900' as FieldId,
  accountTypeFieldId: 'customfield_10901' as FieldId,
  teamFieldId: 'customfield_10902' as FieldId,
  firstIssueId: 70000,
  t0: Date.UTC(2026, 11, 1),
};
const LEGAL = 'skipped:status:10404';
const P = 'proc-s' as ProcedureId;
const APPROVED = Date.UTC(2026, 11, 20);

/** v1 approved from the ground truth (as M2-08 writes it), on the SQLite engine. */
async function setup() {
  const db = sqliteDb();
  const client = { driver: db.driver };
  const truth = refundGroundTruth();
  const log = groundTruthEventLog(truth, IDS);
  const draft = buildDraft(log, { runId: 'run-s' as RunId, procedureId: P });
  if (!('steps' in draft)) throw new Error(draft.kind);
  const built = buildVersionSteps(draft, { wording: {}, rejected: [] }, [...new Set(log.flatMap((c) => c.events.map((e) => e.activityId)))]);
  if (!built.ok) throw new Error(built.error);
  db.db.exec(`INSERT INTO work_procedure (id, project_id, issue_type_id, owner_account_id, created_by, created_at) VALUES ('${P}', '10300', '10206', 'acc-02', 'acc-01', 1)`);
  await approveVersion({ procedureId: P, baseN: 0, steps: built.steps, approvedBy: 'acc-02', approvedAt: APPROVED }, client);
  let id = 0;
  const deps = { client, threshold: () => Promise.resolve({ k: 3, n: 10 }), now: () => APPROVED + 1_000_000, newId: () => `id-${++id}`, log: () => undefined };
  return { db, client, truth, version: built.steps, deps };
}

/**
 * The M3-05 shape: 10 new cases resolved after approval, 6 Enterprise refunds that skip the legal check,
 * replayed by the M3-03 domain and written as the consumer writes them.
 */
async function writeChecks(client: { driver: unknown }, truth: readonly GroundTruthCase[], version: VersionSteps, skips: number, from = 0): Promise<void> {
  const enterprise = truth.filter((t) => t.accountType === 'Enterprise').slice(0, skips);
  const others = truth.filter((t) => t.accountType !== 'Enterprise').slice(0, 10 - skips);
  const batch = [...enterprise.map((t) => ({ ...t, steps: t.steps.filter((s) => s.activity !== 'legalCheck') })), ...others].map((t, i) => ({ ...t, index: 100 + from + i }));
  const cases = groundTruthEventLog(batch, { ...IDS, t0: APPROVED + from * 86_400_000 });
  for (const c of cases) {
    const r = replay(c, version);
    await insertCheck({ issueId: c.issueId, resolvedAt: c.resolvedAt, versionN: 1, procedureId: P, verdict: r.verdict, detail: { deviations: r.deviations, unknownActivities: r.unknownActivities }, createdAt: c.resolvedAt }, client as never);
  }
}

describe('drift alerts on the SQLite engine (M3-04 AC 2, AC 3)', () => {
  it('six skipped:<legalCheckKey> checks out of ten give exactly one open alert', async () => {
    const { db, client, truth, version, deps } = await setup();
    await writeChecks(client, truth, version, 6);
    expect(await evaluateAfterCheck(P, 1, deps)).toBe(1);
    const open = await openAlerts(P, 1, client);
    expect(open).toHaveLength(1);
    expect(open[0]).toMatchObject({ deviationKey: LEGAL, k: 6, windowN: 10 });
    expect(db.all('SELECT COUNT(*) AS c FROM drift_alert')).toEqual([{ c: 1 }]);
  });

  it('continued drift does not duplicate the open alert', async () => {
    const { db, client, truth, version, deps } = await setup();
    await writeChecks(client, truth, version, 6);
    await evaluateAfterCheck(P, 1, deps);
    await writeChecks(client, truth, version, 6, 30);
    expect(await evaluateAfterCheck(P, 1, deps)).toBe(0);
    expect(await evaluateAfterCheck(P, 1, deps)).toBe(0);
    expect(db.all('SELECT COUNT(*) AS c FROM drift_alert')).toEqual([{ c: 1 }]);
  });

  it('a concurrent duplicate insert (the same call twice) leaves one alert row', async () => {
    const { db, client } = await setup();
    const a = { procedureId: P, versionN: 1, deviationKey: LEGAL, windowEnd: APPROVED + 10, k: 6, windowN: 10, createdAt: APPROVED + 11 };
    let n = 0;
    const results = await Promise.all([insertAlert(a, client, () => `a-${++n}`), insertAlert(a, client, () => `a-${++n}`)]);
    expect(results.sort()).toEqual(['duplicate', 'inserted']);
    expect(db.all('SELECT COUNT(*) AS c FROM drift_alert')).toEqual([{ c: 1 }]);
    // The UNIQUE window key is the backstop when the guard races: a second row with the same window_end is refused.
    db.db.exec("INSERT INTO drift_alert_resolution (id, alert_id, procedure_id, version_n, deviation_key, resolution, role, resolved_by, note, run_id, created_at) VALUES ('r', 'a-1', 'proc-s', 1, 'skipped:status:10404', 'reconfirmed', 'owner', 'acc-02', NULL, NULL, 1)");
    expect(await insertAlert(a, client, () => 'a-3')).toBe('duplicate');
  });

  it('2 of 10 opens nothing; after reconfirm the window restarts and the same drift alerts again only once it recurs', async () => {
    const { client, truth, version, deps } = await setup();
    await writeChecks(client, truth, version, 2);
    expect(await evaluateAfterCheck(P, 1, deps)).toBe(0);
    await writeChecks(client, truth, version, 6, 30);
    expect(await evaluateAfterCheck(P, 1, deps)).toBe(1);
    const [alert] = await openAlerts(P, 1, client);
    if (alert === undefined) throw new Error('no alert');
    const found = await findAlert(alert.id, P, client);
    if (found === null) throw new Error('not found');
    expect(await resolveAlert({ alert: found, procedureId: P, resolution: 'reconfirmed', role: 'owner', resolvedBy: 'acc-02', note: null, runId: null, at: APPROVED + 60 * 86_400_000 }, client)).toBe('inserted');
    expect(await resolveAlert({ alert: found, procedureId: P, resolution: 'exception', role: 'admin', resolvedBy: 'acc-01', note: null, runId: null, at: APPROVED + 61 * 86_400_000 }, client)).toBe('duplicate');
    expect(await openAlerts(P, 1, client)).toEqual([]);
    expect((await decisionsFor(P, 1, client)).restartAt[LEGAL]).toBe(APPROVED + 60 * 86_400_000);
    expect(await evaluateAfterCheck(P, 1, deps)).toBe(0);
    await writeChecks(client, truth, version, 6, 90);
    expect(await evaluateAfterCheck(P, 1, deps)).toBe(1);
  });

  it('an exception key never alerts again on this version', async () => {
    const { client, truth, version, deps } = await setup();
    await writeChecks(client, truth, version, 6);
    await evaluateAfterCheck(P, 1, deps);
    const [alert] = await openAlerts(P, 1, client);
    const found = alert === undefined ? null : await findAlert(alert.id, P, client);
    if (found === null) throw new Error('no alert');
    await resolveAlert({ alert: found, procedureId: P, resolution: 'exception', role: 'owner', resolvedBy: 'acc-02', note: 'Legal waived these', runId: null, at: APPROVED + 50 }, client);
    await writeChecks(client, truth, version, 6, 30);
    expect(await evaluateAfterCheck(P, 1, deps)).toBe(0);
    expect((await decisionsFor(P, 1, client)).exceptions).toEqual(new Set([LEGAL]));
  });

  it('openCounts gives open alerts per live procedure on its newest version', async () => {
    const { client, truth, version, deps } = await setup();
    await writeChecks(client, truth, version, 6);
    await evaluateAfterCheck(P, 1, deps);
    expect(await openCounts(client)).toEqual([{ procedureId: P, projectId: '10300', issueTypeId: '10206', versionN: 1, open: 1 }]);
  });

  it('no statement updates or deletes an alert or a resolution', () => {
    for (const sql of Object.values(SQL)) expect(sql).not.toMatch(/^\s*(UPDATE|DELETE)/i);
  });
});
