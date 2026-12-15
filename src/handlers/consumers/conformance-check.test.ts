import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { fixture, replay as replayJira, TRODJR, TRODJR_PROJECT, TRODJR_TASK, type Recorded, type Route } from '../../adapters/jira/replay';
import { checksByVersion } from '../../adapters/sql/checks';
import { sqliteDb } from '../../adapters/sql/sqlite.testkit';
import { approveVersion } from '../../adapters/sql/versions';
import { replay } from '../../domain/conformance';
import type { IssueId, ProcedureId } from '../../domain/ids';
import { buildVersionSteps } from '../../domain/procedure/version';
import { checkIssue, CONFORMANCE_QUEUE, issueIdOf, type ConformanceDeps, type ConformanceEvent } from './conformance-check';
import { collectCases } from './discovery-collect';
import type { RunResultV2 } from './pipeline';

vi.mock('@forge/api', () => ({ default: {}, assumeTrustedRoute: (p: string) => p }));
vi.mock('@forge/events', () => ({ Queue: class {} }));
vi.mock('@forge/kvs', () => ({ kvs: {} }));
vi.mock('@forge/sql', () => ({ sql: {}, migrationRunner: {} }));

/** The recorded TRODJR run_result: the version is approved from it, with every activity it observed. */
const RESULT = JSON.parse(readFileSync('fixtures/runs/TRODJR-run-result.json', 'utf8')) as Extract<RunResultV2, { kind: 'draft' }>;
const OBSERVED = [...new Set(RESULT.mining.variants.flatMap((v) => v.trace))];
const ISSUE = '66483' as IssueId; // TRODJR-60, resolved 2026-12-12T09:49:00.917-0500
const RESOLVED_AT = Date.parse('2026-12-12T09:49:00.917-0500');

/**
 * `GET /issue/{id}`: the recorded search response's issue object (`P1-search-max100.json`; same shape
 * as the issue endpoint). No recording asked for `fields=project`, so the TRODJR project ID the
 * recording's JQL names (`project = TRODJR`, id 10214) is added: BL-01, recorded live in M3-05/M3-GATE.
 */
const ISSUE_ROUTE: Route = (req) => {
  const m = /^\/rest\/api\/3\/issue\/(\d+)\?fields=/.exec(req.path);
  if (m === null) return null;
  const issues = (fixture('P1-search-max100.json').body as { issues: { id: string; fields: Record<string, unknown> }[] }).issues;
  const hit = issues.find((i) => i.id === m[1]);
  return hit === undefined ? { status: 404, body: { errorMessages: ['Issue does not exist or you do not have permission to see it.'] } } : { status: 200, body: { ...hit, fields: { ...hit.fields, project: { id: TRODJR_PROJECT } } } };
};

/** A 429 with the recorded rate-limit header shape (P9); no 429 body was ever recorded (M0-03). */
const RATE_LIMITED: Recorded = { status: 429, body: {}, headers: { ...(fixture('P9-burst-120.json').headers ?? {}), 'x-ratelimit-remaining': '0', 'retry-after': '42' } };

async function setup(approvedAt: number, routes: Route[] = [ISSUE_ROUTE, ...TRODJR]) {
  const sql = sqliteDb();
  const client = { driver: sql.driver };
  const procedureId = 'proc-trodjr' as ProcedureId;
  sql.db.exec(`INSERT INTO work_procedure (id, project_id, issue_type_id, owner_account_id, created_by, created_at) VALUES ('${procedureId}', '${TRODJR_PROJECT}', '${TRODJR_TASK}', 'acc-02', 'acc-01', 1)`);
  const built = buildVersionSteps(RESULT.draft, { wording: {}, rejected: [] }, OBSERVED);
  if (!built.ok) throw new Error(built.error);
  await approveVersion({ procedureId, baseN: 0, steps: built.steps, approvedBy: 'acc-02', approvedAt }, client);
  const pushed: { event: ConformanceEvent; delay: number | undefined }[] = [];
  const after: [ProcedureId, number][] = [];
  const logs: Record<string, unknown>[] = [];
  const jira = replayJira(...routes);
  let id = 0;
  const deps: ConformanceDeps = {
    jira,
    client,
    enqueue: (event, delay) => Promise.resolve(void pushed.push({ event, delay })),
    afterCheck: (p, n) => Promise.resolve(void after.push([p, n])),
    now: () => 1_800_000_000_000,
    random: () => 0,
    newId: () => `check-${++id}`,
    log: (line) => void logs.push(line),
  };
  return { sql, client, procedureId, deps, pushed, after, logs, jira, version: built.steps };
}

describe('conformance-check consumer, replaying the recorded TRODJR changelog bulkfetch', () => {
  it('writes one check whose verdict is the domain replay of the same recorded case, then calls afterCheck', async () => {
    const { sql, client, procedureId, deps, after, logs, jira, version } = await setup(Date.UTC(2026, 11, 1));
    expect(await checkIssue(ISSUE, deps)).toBe('checked');
    const rows = await checksByVersion(procedureId, 1, client);
    expect(rows).toHaveLength(1);
    const cases = await collectCases({ projectId: TRODJR_PROJECT, issueTypeId: TRODJR_TASK }, replayJira(...TRODJR, (r) => (r.path === '/rest/api/3/field' ? 'P8-fields.json' : null)));
    const recorded = cases.find((c) => c.issueId === ISSUE);
    if (recorded === undefined) throw new Error('TRODJR-60 not in the recording');
    const expected = replay(recorded, version);
    expect(rows[0]).toMatchObject({ issueId: ISSUE, resolvedAt: RESOLVED_AT, verdict: expected.verdict, detail: { deviations: expected.deviations, unknownActivities: [] } });
    expect(sql.all('SELECT procedure_id, version_n FROM conformance_check')).toEqual([{ procedure_id: procedureId, version_n: 1 }]);
    expect(after).toEqual([[procedureId, 1]]);
    expect(jira.calls.map((c) => `${c.method} ${c.path.split('?')[0]}`)).toEqual(['GET /rest/api/3/issue/66483', 'POST /rest/api/3/changelog/bulkfetch']);
    expect(jira.calls[1]?.body).toEqual({ issueIdsOrKeys: [ISSUE], fieldIds: ['status'] });
    const checks = logs.filter((l) => l.event === 'conformance');
    const { runId, lagMs, ...line } = checks[0] ?? {};
    expect(checks).toHaveLength(1);
    expect(runId).toMatch(/^chk-/);
    expect(typeof lagMs).toBe('number');
    expect(line).toEqual({ event: 'conformance', issueId: ISSUE, procedureId, outcome: 'checked', versionN: 1, verdict: expected.verdict, deviations: expected.deviations.length, unknown: 0, jiraCalls: 2, ms: 0 });
    // M3-11: one jira_call points line per Jira call, under the check's correlation ID.
    const calls = logs.filter((l) => l.event === 'jira_call');
    expect(calls.map((l) => [l.flow, l.endpoint, l.runId])).toEqual([
      ['conformance', 'issue', runId],
      ['conformance', 'changelog_bulk', runId],
    ]);
  });

  it('a duplicate delivery writes no second check and does not call afterCheck again', async () => {
    const { sql, deps, after } = await setup(Date.UTC(2026, 11, 1));
    expect(await checkIssue(ISSUE, deps)).toBe('checked');
    expect(await checkIssue(ISSUE, deps)).toBe('duplicate');
    expect(await Promise.all([checkIssue(ISSUE, deps), checkIssue(ISSUE, deps)])).toEqual(['duplicate', 'duplicate']);
    expect(sql.all('SELECT id FROM conformance_check')).toEqual([{ id: 'check-1' }]);
    expect(after).toHaveLength(1);
  });

  it('a case resolved before approved_at writes nothing and reads no changelog', async () => {
    const { sql, deps, jira, after } = await setup(RESOLVED_AT + 1);
    expect(await checkIssue(ISSUE, deps)).toBe('before_approval');
    expect(sql.all('SELECT id FROM conformance_check')).toEqual([]);
    expect(jira.calls.map((c) => c.path.split('?')[0])).toEqual(['/rest/api/3/issue/66483']);
    expect(after).toEqual([]);
  });

  it('an issue of a work type with no procedure, or one Jira no longer has, writes nothing', async () => {
    const { sql, deps } = await setup(Date.UTC(2026, 11, 1));
    sql.db.exec("UPDATE work_procedure SET issue_type_id = '99999'");
    expect(await checkIssue(ISSUE, deps)).toBe('no_version');
    expect(await checkIssue('99999999' as IssueId, deps)).toBe('not_found');
    expect(sql.all('SELECT id FROM conformance_check')).toEqual([]);
  });

  it('a recorded-shape 429 requeues { issueId } only, with a delay ≥ Retry-After (42 s), and writes nothing', async () => {
    const { sql, deps, pushed, logs } = await setup(Date.UTC(2026, 11, 1), [() => RATE_LIMITED]);
    expect(await checkIssue(ISSUE, deps)).toBe('requeued');
    expect(pushed).toEqual([{ event: { issueId: ISSUE }, delay: 43 }]);
    expect(Object.keys(pushed[0]?.event ?? {})).toEqual(['issueId']);
    expect(logs.filter((l) => l.event === 'conformance')[0]).toMatchObject({ event: 'conformance', issueId: ISSUE, outcome: 'rate_limited', delaySec: 43 });
    expect(sql.all('SELECT id FROM conformance_check')).toEqual([]);
  });

  it('a 429 on the changelog (after the issue read) requeues the same way', async () => {
    const { deps, pushed } = await setup(Date.UTC(2026, 11, 1), [ISSUE_ROUTE, (r) => (r.path === '/rest/api/3/changelog/bulkfetch' ? RATE_LIMITED : null)]);
    expect(await checkIssue(ISSUE, deps)).toBe('requeued');
    expect(pushed.map((p) => p.delay)).toEqual([43]);
  });

  it('logs IDs and counts only, never issue text', async () => {
    const { deps, logs } = await setup(Date.UTC(2026, 11, 1));
    await checkIssue(ISSUE, deps);
    expect(JSON.stringify(logs)).not.toMatch(/summary|TRODJR-60|Done|In Progress/);
  });
});

describe('queue body', () => {
  it('accepts only { issueId } with a Jira ID', () => {
    expect(issueIdOf({ body: { issueId: '66483' } })).toBe('66483');
    expect(issueIdOf({ body: { issueId: 'TRODJR-60' } })).toBeNull();
    expect(issueIdOf({ body: {} })).toBeNull();
    expect(CONFORMANCE_QUEUE).toBe('conformance');
  });
});
