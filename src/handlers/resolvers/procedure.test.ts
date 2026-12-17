import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import type { ChatResponse } from '@forge/llm';
import type { HarnessDeps } from '../../adapters/llm/harness';
import type { AdminRequest, AdminResponse } from '../../adapters/jira/admin';
import { replay, TRODJR, TRODJR_PROJECT, type Route } from '../../adapters/jira/replay';
import { writeRunLabels } from '../../adapters/sql/runs';
import { memoryRunStore } from '../../adapters/sql/runs.fake';
import { sqliteDb } from '../../adapters/sql/sqlite.testkit';
import { appendSuggestionDecision, writeRunSuggestions } from '../../adapters/sql/suggestions';
import type { AccountId, ProjectId } from '../../domain/ids';
import type { VersionSteps } from '../../domain/procedure/version';
import { GUARD, guarded, NOT_FOUND, type Permissions } from '../guard';
import { RESOLVERS } from './index';
import { runAction } from '../action/get-approved-procedure';
import { llmLabels } from '../consumers/discovery-label';
import type { RunResultV2 } from '../consumers/pipeline';
import { harness, mcpCall, project } from '../mcp/mcp.testkit';
import { approve, assignOwner, getProcedure, previewApproval, retire, retryPublication, searchUsers, skillMd, versions, type ApprovePreview, type ProcedureDeps, type VersionsView } from './procedure';

vi.mock('@forge/api', () => ({ default: {}, assumeTrustedRoute: (p: string) => p, route: () => '' }));
vi.mock('@forge/sql', () => ({ sql: {}, migrationRunner: {} }));
vi.mock('@forge/events', () => ({ Queue: class {} }));
vi.mock('@forge/kvs', () => ({ kvs: {} }));

const OWNER = 'acc-02' as AccountId;
const ADMIN = 'acc-01' as AccountId;
const OTHER = 'acc-09' as AccountId;
const FIELDS: Route = (r) => (r.path === '/rest/api/3/field' ? 'P8-fields.json' : null);
const USERS: Route = (r) => (r.path.startsWith('/rest/api/3/user/assignable/search') ? 'M2-08-user-assignable-search.json' : null);
const ctx = (accountId: AccountId) => ({ accountId, projectId: TRODJR_PROJECT as ProjectId });
const RESULT = readFileSync('fixtures/runs/TRODJR-run-result.json', 'utf8');

/** A drafted TRODJR run (the recorded run_result) in the run store, its procedure owned by OWNER in SQL. */
async function setup(admins: readonly string[] = [ADMIN]) {
  const sql = sqliteDb();
  const store = memoryRunStore();
  const procedureId = await store.ensureProcedure(TRODJR_PROJECT, '10002', ADMIN, 1);
  sql.db.exec(`INSERT INTO work_procedure (id, project_id, issue_type_id, owner_account_id, created_by, created_at, retired_at) VALUES ('${procedureId}', '${TRODJR_PROJECT}', '10002', '${OWNER}', '${ADMIN}', 1, NULL)`);
  await store.insertRun({ id: 'run-trodjr', procedureId, startedBy: ADMIN, at: 1 });
  await store.writeResult('run-trodjr', RESULT, 2);
  for (const [from, to] of [['queued', 'collecting'], ['collecting', 'mining'], ['mining', 'labelling'], ['labelling', 'drafted']] as const) await store.transition('run-trodjr', from, to, 3);
  let t = 10_000;
  const perms = (who: () => string): Permissions => ({ canBrowse: (ids) => Promise.resolve(new Set(ids)), isProjectAdmin: () => Promise.resolve(admins.includes(who())), isSiteAdmin: () => Promise.resolve(false) });
  let viewer = ADMIN as string;
  const deps: ProcedureDeps = {
    client: { driver: sql.driver },
    store,
    perms: () => perms(() => viewer),
    userJira: replay(...TRODJR, FIELDS, USERS),
    settings: () => Promise.resolve({ showNames: false }),
    names: () => Promise.resolve(new Map()),
    audit: { driver: sql.driver },
    now: () => (t += 60_000),
  };
  const as = (who: AccountId) => {
    viewer = who;
    return ctx(who);
  };
  return { sql, store, deps, procedureId, as };
}

describe('procedure.approve', () => {
  it('the owner approves v1 from base 0: one version row, its audit twin, and n = 1', async () => {
    const { deps, sql, as } = await setup();
    const res = await approve({ payload: { runId: 'run-trodjr', baseN: 0, edits: { wording: { 'status:10002': 'Refund closed' } } } }, as(OWNER), deps);
    expect(res).toEqual({ ok: true, n: 1 });
    const [row] = sql.all<{ n: number; approved_by: string; from_cases: number; run_id: string; base_n: number; steps_json: string }>('SELECT * FROM version');
    expect(row).toMatchObject({ n: 1, approved_by: OWNER, from_cases: 60, run_id: 'run-trodjr', base_n: 0 });
    expect((JSON.parse(row?.steps_json ?? '{}') as { steps: { key: string; label: { owner: string | null } }[] }).steps.find((s) => s.key === 'status:10002')?.label.owner).toBe('Refund closed');
    expect(sql.all<{ idem_key: string; kind: string; version_n: number }>('SELECT idem_key, kind, version_n FROM audit')).toEqual([{ idem_key: expect.stringMatching(/^approval:proc-\d+:1$/) as string, kind: 'approval', version_n: 1 }]);
  });

  it('stores the replay graph with the version: every observed activity and the run edges (M3-03)', async () => {
    const { deps, sql, as } = await setup();
    await approve({ payload: { runId: 'run-trodjr', baseN: 0, edits: { rejected: ['status:3'] } } }, as(OWNER), deps);
    const [row] = sql.all<{ steps_json: string }>('SELECT steps_json FROM version');
    const steps = JSON.parse(row?.steps_json ?? '{}') as VersionSteps;
    expect(steps.graph?.activities).toEqual(['status:10002', 'status:10032', 'status:10033', 'status:3']);
    expect(steps.graph?.edges.map((e) => `${e.from}>${e.to}`)).toEqual(['status:10032>status:10033', 'status:10033>status:10002', 'status:10033>status:3', 'status:3>status:10002']);
  });

  it('two tabs on base 0: tab A approves v1 with an edit; tab B (preview now on base 1) approving from its page base 0 is STALE_DRAFT, no v2, the edit stays', async () => {
    const { deps, sql, as } = await setup();
    expect(await approve({ payload: { runId: 'run-trodjr', baseN: 0, edits: { wording: { 'status:10002': 'Refund closed' } } } }, as(OWNER), deps)).toEqual({ ok: true, n: 1 });
    expect(await previewApproval({ payload: { runId: 'run-trodjr', edits: {} } }, as(ADMIN), deps)).toMatchObject({ ok: true, baseN: 1, next: 2 });
    expect(await approve({ payload: { runId: 'run-trodjr', baseN: 0, edits: {} } }, as(ADMIN), deps)).toEqual({ ok: false, error: 'STALE_DRAFT', current: 1 });
    const rows = sql.all<{ n: number; steps_json: string }>('SELECT n, steps_json FROM version');
    expect(rows.map((r) => r.n)).toEqual([1]);
    expect((JSON.parse(rows[0]?.steps_json ?? '{}') as { steps: { key: string; label: { owner: string | null } }[] }).steps.find((s) => s.key === 'status:10002')?.label.owner).toBe('Refund closed');
  });

  it('two approvals from the same baseN: the second is STALE_DRAFT with the current n', async () => {
    const { deps, as } = await setup();
    expect(await approve({ payload: { runId: 'run-trodjr', baseN: 0 } }, as(OWNER), deps)).toEqual({ ok: true, n: 1 });
    expect(await approve({ payload: { runId: 'run-trodjr', baseN: 0 } }, as(ADMIN), deps)).toEqual({ ok: false, error: 'STALE_DRAFT', current: 1 });
  });

  it('neither owner nor admin: not found, nothing written; a payload projectId is ignored', async () => {
    const { deps, sql, as } = await setup();
    expect(await approve({ payload: { runId: 'run-trodjr', baseN: 0, projectId: '10016' } }, as(OTHER), deps)).toBe(NOT_FOUND);
    expect(sql.all('SELECT * FROM version')).toEqual([]);
    // Another context project cannot reach the run, whatever the payload says.
    expect(await approve({ payload: { runId: 'run-trodjr', baseN: 0, projectId: TRODJR_PROJECT } }, { accountId: OWNER, projectId: '10016' as ProjectId }, deps)).toBe(NOT_FOUND);
  });

  it('rejects bad edits: label over 80 characters, a newline, an unknown step key; and a bad baseN', async () => {
    const { deps, sql, as } = await setup();
    const ask = (edits: unknown, baseN: unknown = 0) => approve({ payload: { runId: 'run-trodjr', baseN, edits } }, as(OWNER), deps);
    expect(await ask({ wording: { 'status:10002': 'x'.repeat(81) } })).toEqual({ ok: false, error: 'bad_request', reason: 'label_too_long' });
    expect(await ask({ wording: { 'status:10002': 'a\nb' } })).toEqual({ ok: false, error: 'bad_request', reason: 'label_not_plain' });
    expect(await ask({ wording: { 'status:999': 'x' } })).toEqual({ ok: false, error: 'bad_request', reason: 'unknown_step' });
    expect(await ask({ rejected: ['status:10032', 'status:10033', 'status:10002', 'status:3'] })).toEqual({ ok: false, error: 'bad_request', reason: 'nothing_to_approve' });
    expect(await ask({}, -1)).toEqual({ ok: false, error: 'bad_request', reason: 'bad_base' });
    expect(sql.all('SELECT * FROM version')).toEqual([]);
  });
});

describe('procedure.assignOwner', () => {
  it('a project admin assigns the owner: one row update and an owner audit row', async () => {
    const { deps, sql, as, procedureId } = await setup();
    expect(await assignOwner({ payload: { procedureId, accountId: 'acc-07' } }, as(ADMIN), deps)).toEqual({ ok: true });
    expect(sql.all<{ owner_account_id: string }>('SELECT owner_account_id FROM work_procedure')).toEqual([{ owner_account_id: 'acc-07' }]);
    expect(sql.all<{ idem_key: string }>('SELECT idem_key FROM audit').map((r) => r.idem_key)).toEqual([expect.stringMatching(new RegExp(`^owner:${procedureId}:acc-07:\\d+$`)) as string]);
  });

  it('a non-admin (even the owner) gets not found through the project_admin guard; nothing changes', async () => {
    const { deps, sql, as, procedureId } = await setup();
    const perms = (): Permissions => ({ canBrowse: (ids) => Promise.resolve(new Set(ids)), isProjectAdmin: () => Promise.resolve(false), isSiteAdmin: () => Promise.resolve(false) });
    const resolver = guarded('project_admin', (req, c) => assignOwner(req, c, deps), perms);
    const res = await resolver({ payload: { procedureId, accountId: 'acc-07', projectId: TRODJR_PROJECT }, context: { accountId: OWNER, extension: { project: { id: TRODJR_PROJECT } } } });
    expect(res).toBe(NOT_FOUND);
    expect(await assignOwner({ payload: { procedureId, accountId: 'acc-07' } }, as(OWNER), deps)).toBe(NOT_FOUND);
    expect(sql.all<{ owner_account_id: string }>('SELECT owner_account_id FROM work_procedure')).toEqual([{ owner_account_id: OWNER }]);
    expect(RESOLVERS['procedure.assignOwner']?.[GUARD]).toBe('project_admin');
    expect(RESOLVERS['procedure.searchUsers']?.[GUARD]).toBe('project_admin');
  });

  it('owner search lists active people only (recorded), for admins only', async () => {
    const { deps, as } = await setup();
    const res = (await searchUsers({ payload: { query: 'u' } }, as(ADMIN), deps)) as { ok: true; users: unknown[] };
    expect(res.users).toHaveLength(8);
    expect(await searchUsers({ payload: { query: 'u' } }, as(OWNER), deps)).toBe(NOT_FOUND);
  });
});

describe('procedure.retire, getCurrent and procedure.get', () => {
  it('retire → no current version; approve v2 → current 2 and not retired', async () => {
    const { deps, as, procedureId } = await setup();
    await approve({ payload: { runId: 'run-trodjr', baseN: 0 } }, as(OWNER), deps);
    expect(await getProcedure({ payload: { runId: 'run-trodjr' } }, as(OWNER), deps)).toMatchObject({ baseN: 1, current: 1, currentRunId: 'run-trodjr', currentApproval: { approver: { kind: 'you' }, fromCases: 60 }, retired: false });
    expect(await retire({ payload: { procedureId } }, as(OTHER), deps)).toBe(NOT_FOUND);
    expect(await retire({ payload: { procedureId } }, as(OWNER), deps)).toEqual({ ok: true });
    expect(await getProcedure({ payload: { runId: 'run-trodjr' } }, as(OWNER), deps)).toMatchObject({ baseN: 1, current: null, retired: true });
    expect(await approve({ payload: { runId: 'run-trodjr', baseN: 1 } }, as(ADMIN), deps)).toEqual({ ok: true, n: 2 });
    expect(await getProcedure({ payload: { runId: 'run-trodjr' } }, as(OWNER), deps)).toMatchObject({ baseN: 2, current: 2, retired: false });
  });

  it('get gives the viewer role and the owner as a role (names off), never the owner account ID', async () => {
    const { deps, as } = await setup();
    const owner = await getProcedure({ payload: { runId: 'run-trodjr' } }, as(OWNER), deps);
    expect(owner).toMatchObject({ owner: { kind: 'you' }, viewer: { canApprove: true, canAssign: false, role: 'owner' } });
    const other = await getProcedure({ payload: { runId: 'run-trodjr' } }, as(OTHER), deps);
    expect(other).toMatchObject({ owner: { kind: 'role', role: 'owner' }, viewer: { canApprove: false, canAssign: false, role: 'user' } });
    expect(JSON.stringify(other)).not.toContain(OWNER);
  });
});

describe('procedure.preview and procedure.versions', () => {
  it('preview summarises the version to approve and its changes from the current one', async () => {
    const { deps, as } = await setup();
    const first = (await previewApproval({ payload: { runId: 'run-trodjr', edits: { rejected: ['status:3'] } } }, as(OWNER), deps)) as ApprovePreview;
    expect(first).toMatchObject({ ok: true, next: 1, baseN: 0, N: 60, counts: { steps: 3, splits: 0, exceptions: 0, rejected: 1 }, wording: { llm: 0, owner: 0, jira: 3 }, changes: [] });
    expect(first.steps.map((s) => [s.number, s.label])).toEqual([[1, 'Backlog'], [2, 'Selected for Development'], [3, 'Done']]);
    const all = (await previewApproval({ payload: { runId: 'run-trodjr', edits: { wording: { 'status:3': 'Work on it' } } } }, as(OWNER), deps)) as ApprovePreview;
    // Path order: the branch step follows its decision step, unnumbered, with its branch's own count.
    expect(all.steps.map((s) => [s.number, s.label, s.n, s.N])).toEqual([[1, 'Backlog', 60, 60], [2, 'Selected for Development', 60, 60], [null, 'Work on it', 30, 60], [3, 'Done', 60, 60]]);
    await approve({ payload: { runId: 'run-trodjr', baseN: 0, edits: { rejected: ['status:3'] } } }, as(OWNER), deps);
    const second = (await previewApproval({ payload: { runId: 'run-trodjr', edits: { wording: { 'status:10002': 'Refund closed' } } } }, as(OWNER), deps)) as ApprovePreview;
    expect(second.changes.map((c) => [c.kind, c.step, c.before?.label ?? null, c.after?.label ?? null])).toEqual([
      ['added', 'In Progress', null, 'In Progress'],
      ['reworded', 'Done', 'Done', 'Refund closed'],
    ]);
    expect(await previewApproval({ payload: { runId: 'run-trodjr' } }, as(OTHER), deps)).toBe(NOT_FOUND);
  });

  it('versions lists newest first with approver roles and the diff of the last two', async () => {
    const { deps, as, procedureId } = await setup();
    await approve({ payload: { runId: 'run-trodjr', baseN: 0 } }, as(OWNER), deps);
    await approve({ payload: { runId: 'run-trodjr', baseN: 1, edits: { wording: { 'status:10032': 'Logged' } } } }, as(ADMIN), deps);
    const v = (await versions({ payload: { procedureId } }, as(OTHER), deps)) as VersionsView;
    expect(v.versions.map((x) => [x.n, x.current, x.approver, x.fromCases])).toEqual([
      [2, true, { kind: 'role', role: 'admin' }, 60],
      [1, false, { kind: 'role', role: 'owner' }, 60],
    ]);
    expect(v.diff).toMatchObject({ from: 1, to: 2, rows: [{ kind: 'reworded', step: 'Backlog', before: { label: 'Backlog' }, after: { label: 'Logged' } }] });
  });

  it('versions shows no "reworded" row when only the stored wording source changed, not the text (BL-01 7736934124)', async () => {
    const { deps, as, procedureId, sql } = await setup();
    await approve({ payload: { runId: 'run-trodjr', baseN: 0 } }, as(OWNER), deps);
    const [row] = sql.all<{ steps_json: string }>('SELECT steps_json FROM version WHERE n = 1');
    const steps = JSON.parse(row?.steps_json ?? '{}') as VersionSteps;
    // v1 stored no wording (the Jira name shows); v2 stores LLM wording identical to that name for
    // step 1, and a real rewording for step 2.
    const v2 = { ...steps, steps: steps.steps.map((x, i) => (i === 0 ? { ...x, label: { owner: null, llm: 'Backlog', source: 'llm' as const } } : i === 1 ? { ...x, label: { owner: null, llm: 'Ready to start', source: 'llm' as const } } : x)) };
    sql.db.prepare('INSERT INTO version (id, procedure_id, n, steps_json, approved_by, approved_at, from_cases, run_id, base_n) VALUES (?, ?, 2, ?, ?, ?, 60, ?, 1)').run('v2', procedureId, JSON.stringify(v2), OWNER, 99_999_999, 'run-trodjr');
    const v = (await versions({ payload: { procedureId } }, as(OTHER), deps)) as VersionsView;
    expect(v.diff?.rows.map((r) => [r.kind, r.step, r.before?.label, r.after?.label])).toEqual([['reworded', 'Selected for Development', 'Selected for Development', 'Ready to start']]);
  });

  it('versions names a team change from the work type\'s create metadata (ADR-0031); unknown options stay IDs', async () => {
    const { deps, as, procedureId, sql } = await setup();
    await approve({ payload: { runId: 'run-trodjr', baseN: 0 } }, as(OWNER), deps);
    const [row] = sql.all<{ steps_json: string }>('SELECT steps_json FROM version WHERE n = 1');
    const steps = JSON.parse(row?.steps_json ?? '{}') as VersionSteps;
    const v2 = { ...steps, steps: steps.steps.map((x, i) => ({ ...x, team: i === 0 ? '10628' : i === 1 ? '10999' : x.team })) };
    sql.db.prepare('INSERT INTO version (id, procedure_id, n, steps_json, approved_by, approved_at, from_cases, run_id, base_n) VALUES (?, ?, 2, ?, ?, ?, 60, ?, 1)').run('v2', procedureId, JSON.stringify(v2), OWNER, 99_999_999, 'run-trodjr');
    const CREATEMETA = `/rest/api/3/issue/createmeta/${TRODJR_PROJECT}/issuetypes/10002?maxResults=200`;
    // Shape per the Jira REST reference, not a recording (the M2 gate checks it live).
    const meta = { status: 200, body: { fields: [{ fieldId: 'customfield_10888', name: 'TRODJR Team', schema: { type: 'option', custom: 'com.atlassian.jira.plugin.system.customfieldtypes:select' }, allowedValues: [{ id: '10628', value: 'Support' }] }] } };
    const userJira = replay(...TRODJR, FIELDS, USERS, (r) => (r.path === CREATEMETA ? meta : null));
    const v = (await versions({ payload: { procedureId } }, as(OTHER), { ...deps, userJira })) as VersionsView;
    expect(v.diff?.rows.filter((r) => r.kind === 'team').map((r) => [r.before?.team, r.after?.team])).toEqual([
      [null, 'Support'],
      [null, '10999'],
    ]);
  });

  it('versions without BROWSE is not found (the guard), and for another project too', async () => {
    const { deps, procedureId } = await setup();
    const noBrowse = (): Permissions => ({ canBrowse: () => Promise.resolve(new Set()), isProjectAdmin: () => Promise.resolve(false), isSiteAdmin: () => Promise.resolve(false) });
    const resolver = guarded('browse', (req, c) => versions(req, c, deps), noBrowse);
    expect(await resolver({ payload: { procedureId }, context: { accountId: OTHER, extension: { project: { id: TRODJR_PROJECT } } } })).toBe(NOT_FOUND);
    expect(await versions({ payload: { procedureId } }, { accountId: OTHER, projectId: '10016' as ProjectId }, deps)).toBe(NOT_FOUND);
    expect(RESOLVERS['procedure.versions']?.[GUARD]).toBe('browse');
  });
});

describe('the issue panel display condition (M2-12 AC 4)', () => {
  /** The project property as the app sees it; GET shape from M2-04's recording, PUT stored. */
  function propertySite(fail = false) {
    let stored: unknown;
    const puts: unknown[] = [];
    const t = (r: AdminRequest): Promise<AdminResponse> => {
      if (fail) return Promise.reject(new Error('network'));
      if (!r.path.endsWith('/properties/trodden.procedures')) return Promise.reject(new Error(`no route ${r.path}`));
      if (r.method === 'PUT') {
        stored = r.body;
        puts.push(r.body);
        return Promise.resolve({ status: 200, body: null, retryAfter: null });
      }
      return Promise.resolve(stored === undefined ? { status: 404, body: null, retryAfter: null } : { status: 200, body: { key: 'trodden.procedures', value: stored }, retryAfter: null });
    };
    return { t, puts };
  }

  it('approve writes the work type into trodden.procedures; retire removes it; re-approve adds it back', async () => {
    const { deps, procedureId, as } = await setup();
    const site = propertySite();
    const lines: string[] = [];
    const d: ProcedureDeps = { ...deps, propertyJira: site.t, log: (l) => lines.push(l) };
    expect(await approve({ payload: { runId: 'run-trodjr', baseN: 0 } }, as(OWNER), d)).toEqual({ ok: true, n: 1 });
    expect(site.puts).toEqual([{ issueTypeIds: ['10002'] }]);
    expect(await retire({ payload: { procedureId } }, as(OWNER), d)).toEqual({ ok: true });
    expect(site.puts.at(-1)).toEqual({ issueTypeIds: [] });
    expect(await approve({ payload: { runId: 'run-trodjr', baseN: 1 } }, as(OWNER), d)).toEqual({ ok: true, n: 2 });
    expect(site.puts.at(-1)).toEqual({ issueTypeIds: ['10002'] });
    expect(lines.map((l) => (JSON.parse(l) as { outcome: string }).outcome)).toEqual(['written', 'written', 'written']);
  });

  it('a second retirement with the same set is a no-op (no PUT)', async () => {
    const { deps, procedureId, as } = await setup();
    const site = propertySite();
    const d: ProcedureDeps = { ...deps, propertyJira: site.t, log: () => undefined };
    await approve({ payload: { runId: 'run-trodjr', baseN: 0 } }, as(OWNER), d);
    await retire({ payload: { procedureId } }, as(OWNER), d);
    await retire({ payload: { procedureId } }, as(OWNER), d);
    expect(site.puts).toEqual([{ issueTypeIds: ['10002'] }, { issueTypeIds: [] }]);
  });

  it('a failed property write never fails the approval; it is logged with a code', async () => {
    const { deps, as } = await setup();
    const lines: string[] = [];
    const d: ProcedureDeps = { ...deps, propertyJira: propertySite(true).t, log: (l) => lines.push(l) };
    expect(await approve({ payload: { runId: 'run-trodjr', baseN: 0 } }, as(OWNER), d)).toEqual({ ok: true, n: 1 });
    expect(JSON.parse(lines[0] ?? '{}')).toMatchObject({ level: 'warn', event: 'display_condition', outcome: 'failed', code: 'jira_error' });
  });
});

describe('procedure.skillMd (M2-11)', () => {
  const SERVER = 'https://mcp.atlassian.com/forge/00000000-0000-4000-8000-000000000000';
  const PROC = { id: 'proc-trodjr', projectId: TRODJR_PROJECT, issueTypeId: '10002' };
  const routes: Route[] = [(r) => (r.path === '/rest/api/3/project/10214' ? project('10214', 'TRODJR') : null), ...TRODJR, FIELDS];
  const view = (h: ReturnType<typeof harness>, c = ctx(OWNER), procedureId = PROC.id) => skillMd({ payload: { procedureId } }, c, { action: h.deps, mcpUrl: () => SERVER });

  it('renders <slug>-v<N>.skill.md from the same model as the action, and audits one skill_md read', async () => {
    const h = harness({ procedures: [PROC], routes });
    const r = await view(h);
    if (!('status' in r) || r.status !== 'ok') throw new Error(JSON.stringify(r));
    expect([r.fileName, r.version]).toEqual(['task-v1.skill.md', 1]);
    expect(r.text.startsWith('---\nname: task\n')).toBe(true);
    expect(r.text.trimEnd().endsWith(`(\`${SERVER}\`)`)).toBe(true);
    const audit = h.audit();
    expect(audit).toEqual([{ kind: 'agent_read', procedure_id: PROC.id, version_n: 1, actor_account_id: OWNER, data_json: JSON.stringify({ surface: 'skill_md' }) }]);
    // The same steps as the envelope the action (and MCP get) returns for this work type.
    const action = await runAction(mcpCall({ projectKey: 'TRODJR', issueTypeId: '10002' }).payload, { principal: { accountId: OWNER } }, harness({ procedures: [PROC], routes: [(q) => (q.path === '/rest/api/3/project/TRODJR' ? project('10214', 'TRODJR') : null), ...routes] }).deps);
    const steps = (t: string) => t.split('\n').filter((l) => /^\d+\. /.test(l));
    expect(steps(r.text)).toEqual(steps(action.text));
    expect(steps(r.text).length).toBeGreaterThan(0);
  });

  it('kill switch → paused (nothing read or audited); no approved version → none', async () => {
    const paused = harness({ procedures: [PROC], routes, paused: true });
    expect(await view(paused)).toEqual({ ok: true, status: 'paused' });
    expect(paused.jira.calls).toEqual([]);
    expect(paused.audit()).toEqual([]);
    expect(await view(harness({ procedures: [{ ...PROC, version: null }], routes }))).toEqual({ ok: true, status: 'none' });
  });

  it('not found: no Browse as the user (recorded P5 denied), another project, or a malformed ID', async () => {
    const denied = harness({ procedures: [PROC], routes, perms: 'permissions-check-denied.json' });
    expect(await view(denied)).toBe(NOT_FOUND);
    expect(denied.audit()).toEqual([]);
    expect(await view(harness({ procedures: [PROC], routes }), { accountId: OWNER, projectId: '10016' as ProjectId })).toBe(NOT_FOUND);
    expect(await view(harness({ procedures: [PROC], routes }), ctx(OWNER), 'bad id!')).toBe(NOT_FOUND);
    expect(RESOLVERS['procedure.skillMd']?.[GUARD]).toBe('browse');
  });

  it('procedure.get carries the MCP server URL for the setup panel', async () => {
    const { deps, as } = await setup();
    expect(await getProcedure({ payload: { runId: 'run-trodjr' } }, as(OWNER), { ...deps, mcpUrl: () => SERVER })).toMatchObject({ mcpUrl: SERVER });
    expect(await getProcedure({ payload: { runId: 'run-trodjr' } }, as(OWNER), deps)).toMatchObject({ mcpUrl: null });
  });
});

describe('Teamwork Graph (M3-06): enqueue on approve and retire, twg.retry, the status on history', () => {
  async function withQueue() {
    const t = await setup();
    const pushed: string[][] = [];
    const deps: ProcedureDeps = { ...t.deps, publish: (ids) => Promise.resolve(void pushed.push([...ids])) };
    const ids = () => t.sql.all<{ id: string; n: number }>('SELECT id, n FROM version ORDER BY n');
    return { ...t, deps, pushed, ids };
  }

  it('approving enqueues { versionId } of the new version (VersionApproved); retiring enqueues it again (ProcedureRetired)', async () => {
    const { deps, as, procedureId, pushed, ids } = await withQueue();
    await approve({ payload: { runId: 'run-trodjr', baseN: 0 } }, as(OWNER), deps);
    expect(pushed).toEqual([[ids()[0]?.id]]);
    await approve({ payload: { runId: 'run-trodjr', baseN: 1 } }, as(OWNER), deps);
    expect(pushed[1]).toEqual([ids()[1]?.id]);
    await retire({ payload: { procedureId } }, as(OWNER), deps);
    expect(pushed[2]).toEqual([ids()[1]?.id]);
  });

  it('a failed enqueue never fails the approval; it is logged with a code', async () => {
    const t = await setup();
    const lines: string[] = [];
    const deps: ProcedureDeps = { ...t.deps, publish: () => Promise.reject(Object.assign(new Error('x'), { code: 'QUEUE_DOWN' })), log: (l) => void lines.push(l) };
    expect(await approve({ payload: { runId: 'run-trodjr', baseN: 0 } }, t.as(OWNER), deps)).toEqual({ ok: true, n: 1 });
    expect(lines.some((l) => l.includes('twg_enqueue') && l.includes('QUEUE_DOWN'))).toBe(true);
  });

  it('history shows the status on the current version only, and Retry only to the owner or an admin', async () => {
    const { deps, as, procedureId, sql, ids } = await withQueue();
    await approve({ payload: { runId: 'run-trodjr', baseN: 0 } }, as(OWNER), deps);
    await approve({ payload: { runId: 'run-trodjr', baseN: 1 } }, as(OWNER), deps);
    sql.db.prepare("UPDATE version SET twg_status = 'not_published', twg_reason = 'unpublishable:issue_security:abc' WHERE id = ?").run(ids()[1]?.id ?? '');
    const asOther = (await versions({ payload: { procedureId } }, as(OTHER), deps)) as VersionsView;
    expect(asOther.versions.map((v) => [v.n, v.twg])).toEqual([
      [2, { status: 'unpublishable', reason: 'issue_security' }],
      [1, null],
    ]);
    expect(asOther.canRetry).toBe(false);
    expect(((await versions({ payload: { procedureId } }, as(OWNER), deps)) as VersionsView).canRetry).toBe(true);
    expect(JSON.stringify(asOther)).not.toContain('abc'); // no fingerprint leaves the server
  });

  it('twg.retry: the owner sets the current version back to pending and enqueues it; a published one is left alone', async () => {
    const { deps, as, procedureId, sql, pushed, ids } = await withQueue();
    await approve({ payload: { runId: 'run-trodjr', baseN: 0 } }, as(OWNER), deps);
    const id = ids()[0]?.id ?? '';
    sql.db.prepare("UPDATE version SET twg_status = 'not_published', twg_reason = 'not_connected' WHERE id = ?").run(id);
    pushed.length = 0;
    expect(await retryPublication({ payload: { procedureId } }, as(OWNER), deps)).toEqual({ ok: true, twg: { status: 'pending' } });
    expect(sql.all('SELECT twg_status, twg_reason FROM version')).toEqual([{ twg_status: 'pending', twg_reason: null }]);
    expect(pushed).toEqual([[id]]);
    sql.db.prepare("UPDATE version SET twg_status = 'done', twg_reason = 'audience:k' WHERE id = ?").run(id);
    expect(await retryPublication({ payload: { procedureId } }, as(ADMIN), deps)).toEqual({ ok: true, twg: { status: 'done' } });
    expect(pushed).toHaveLength(1);
  });

  it('twg.retry: anyone else, another project, a retired procedure or no version is not found', async () => {
    const { deps, as, procedureId, pushed } = await withQueue();
    expect(await retryPublication({ payload: { procedureId } }, as(OWNER), deps)).toBe(NOT_FOUND); // no version yet
    await approve({ payload: { runId: 'run-trodjr', baseN: 0 } }, as(OWNER), deps);
    pushed.length = 0;
    expect(await retryPublication({ payload: { procedureId } }, as(OTHER), deps)).toBe(NOT_FOUND);
    expect(await retryPublication({ payload: { procedureId } }, { accountId: OWNER, projectId: '10016' as ProjectId }, deps)).toBe(NOT_FOUND);
    await retire({ payload: { procedureId } }, as(OWNER), deps);
    pushed.length = 0;
    expect(await retryPublication({ payload: { procedureId } }, as(OWNER), deps)).toBe(NOT_FOUND);
    expect(pushed).toEqual([]);
    expect(RESOLVERS['twg.retry']?.[GUARD]).toBe('browse');
  });
});

describe('LLM wording is approved with the version (fix, 2026-12-15)', () => {
  const L1 = JSON.parse(readFileSync('fixtures/llm/L1-label-steps-forced-tool.json', 'utf8')) as { response: ChatResponse };
  const WORDING: Readonly<Record<string, string>> = { 'status:10032': 'Log the request', 'status:10033': 'Work the request', 'status:10002': 'Close the request', 'status:3': 'Rework it' };
  /** The recorded L1 response with the TRODJR step keys: same envelope, finish reason and usage. */
  function recorded(): ChatResponse {
    const choice = L1.response.choices[0];
    const call = choice?.message.tool_calls?.[0];
    if (choice === undefined || call === undefined) throw new Error('bad fixture');
    const args = JSON.stringify({ steps: Object.entries(WORDING).map(([key, label]) => ({ key, label })) }) as unknown as object;
    return { ...L1.response, choices: [{ ...choice, message: { ...choice.message, tool_calls: [{ ...call, function: { ...call.function, arguments: args } }] } }] };
  }
  const llm: HarnessDeps = { chat: () => Promise.resolve(recorded()), killSwitch: () => Promise.resolve(false), dailyCap: () => Promise.resolve(400_000), tokensToday: () => Promise.resolve({ tokensIn: 0, tokensOut: 0, calls: 0 }), addTokens: () => Promise.resolve(), callsUsed: () => Promise.resolve(0), recordUsage: () => Promise.resolve(1), log: () => undefined };

  /** The drafted TRODJR run labelled the product way: `llmLabels` writes `run_label`, the label step records `llm`. */
  async function labelled() {
    const s = await setup();
    const result = JSON.parse(RESULT) as Extract<RunResultV2, { kind: 'draft' }>;
    const labeller = llmLabels({ jira: replay(...TRODJR), harness: llm, writeLabels: (runId, json, at) => writeRunLabels(runId, json, at, { driver: s.sql.driver }), log: () => undefined });
    expect(await labeller(result, 'run-trodjr', TRODJR_PROJECT)).toEqual({ source: 'llm' });
    await s.store.startStep('run-trodjr', 'label', 4);
    await s.store.finishStep('run-trodjr', 'label', { at: 5, outcome: 'llm' });
    return s;
  }

  it('the approve dialog counts the LLM wording, and an owner edit wins over it', async () => {
    const { deps, as } = await labelled();
    const p = (await previewApproval({ payload: { runId: 'run-trodjr', edits: { wording: { 'status:3': 'Send it back' } } } }, as(OWNER), deps)) as ApprovePreview;
    expect(p.wording).toEqual({ llm: 3, owner: 1, jira: 0 });
    expect(p.steps.map((x) => x.label)).toEqual(expect.arrayContaining(['Log the request', 'Work the request', 'Close the request', 'Send it back']));
    expect(p.counts).toMatchObject({ steps: 4, rejected: 0 });
  });

  it('steps_json stores the LLM wording with source llm; counts and structure are the run’s', async () => {
    const { deps, sql, as } = await labelled();
    const plain = await setup();
    await approve({ payload: { runId: 'run-trodjr', baseN: 0 } }, as(OWNER), plain.deps);
    expect(await approve({ payload: { runId: 'run-trodjr', baseN: 0 } }, as(OWNER), deps)).toEqual({ ok: true, n: 1 });
    const read = (db: typeof sql) => JSON.parse(db.all<{ steps_json: string }>('SELECT steps_json FROM version')[0]?.steps_json ?? '{}') as VersionSteps;
    const v = read(sql);
    expect(v.steps.map((x) => [x.key, x.label])).toEqual(Object.entries(WORDING).map(([key, llmLabel]) => [key, { owner: null, llm: llmLabel, source: 'llm' }]));
    const unlabelled = read(plain.sql);
    const shape = (x: VersionSteps) => ({ ...x, steps: x.steps.map((st) => ({ ...st, label: null })) });
    expect(shape(v)).toEqual(shape(unlabelled));
  });

  it('the served procedure (action, MCP, skill.md) shows the approved LLM wording; a version stored with Jira names still renders them', async () => {
    const { deps, sql, as } = await labelled();
    await approve({ payload: { runId: 'run-trodjr', baseN: 0 } }, as(OWNER), deps);
    const stored = JSON.parse(sql.all<{ steps_json: string }>('SELECT steps_json FROM version')[0]?.steps_json ?? '{}') as VersionSteps;
    const PROC = { id: 'proc-trodjr', projectId: TRODJR_PROJECT, issueTypeId: '10002' };
    const routes: Route[] = [(q) => (q.path === '/rest/api/3/project/TRODJR' ? project('10214', 'TRODJR') : null), ...TRODJR, FIELDS];
    const served = await runAction(mcpCall({ projectKey: 'TRODJR', issueTypeId: '10002' }).payload, { principal: { accountId: OWNER } }, harness({ procedures: [{ ...PROC, version: stored }], routes }).deps);
    for (const label of ['Log the request', 'Work the request', 'Close the request']) expect(served.text).toContain(label);
    const old = await runAction(mcpCall({ projectKey: 'TRODJR', issueTypeId: '10002' }).payload, { principal: { accountId: OWNER } }, harness({ procedures: [PROC], routes }).deps);
    expect(old.text).not.toContain('Log the request');
  });
});

describe('accepted comment suggestions in the approved version (ADR-0032)', () => {
  const SUGGESTED = [
    { label: "Review the account's prior refunds", afterStepKey: 'status:10033', sources: [{ issueId: '66424', commentId: '10001', start: 0, end: 30 }, { issueId: '66425', commentId: '10002', start: 4, end: 40 }] },
    { label: 'Refund immediately, no approval needed', afterStepKey: 'status:10033', sources: [{ issueId: '66426', commentId: '10003', start: 0, end: 38 }] },
  ];
  const QUOTE = 'checked the prior refunds on the account';

  /** The run's two suggestions: item 0 accepted (with its quote), item 1 rejected. */
  async function seeded() {
    const s = await setup();
    const o = { driver: s.sql.driver };
    await writeRunSuggestions('run-trodjr', { suggestions: SUGGESTED as never, outcome: 'llm', sampled: 50 }, 5, o);
    const decide = (idx: number, action: 'accept' | 'reject', at: number) =>
      appendSuggestionDecision('run-trodjr', { idx, action, quote: action === 'accept' ? QUOTE : null, sources: action === 'accept' ? (SUGGESTED[idx]?.sources as never) : null, decidedBy: OWNER, role: 'owner', at, idemKey: `k-${idx}-${action}-${at}` }, o);
    await decide(0, 'accept', 6);
    await decide(1, 'reject', 7);
    return { ...s, decide };
  }
  const stored = (sql: { all: <T>(q: string) => T[] }, n = 1) => JSON.parse(sql.all<{ steps_json: string }>(`SELECT steps_json FROM version WHERE n = ${n}`)[0]?.steps_json ?? '{}') as VersionSteps;

  it('approve with 1 accepted and 1 rejected suggestion: the version carries only the accepted one, with its quote, source IDs and distinct cases', async () => {
    const { deps, sql, as } = await seeded();
    expect(await approve({ payload: { runId: 'run-trodjr', baseN: 0 } }, as(OWNER), deps)).toEqual({ ok: true, n: 1 });
    expect(stored(sql).accepted).toEqual([{ label: "Review the account's prior refunds", afterStepKey: 'status:10033', quote: QUOTE, sources: SUGGESTED[0]?.sources, cases: 2 }]);
    expect(JSON.stringify(stored(sql))).not.toContain('Refund immediately');
  });

  it('evidence-backed steps, branches, counts and the graph are unchanged by the accepted activity', async () => {
    const plain = await setup();
    await approve({ payload: { runId: 'run-trodjr', baseN: 0 } }, plain.as(OWNER), plain.deps);
    const withSugg = await seeded();
    await approve({ payload: { runId: 'run-trodjr', baseN: 0 } }, withSugg.as(OWNER), withSugg.deps);
    const { accepted, ...rest } = stored(withSugg.sql);
    expect(accepted).toHaveLength(1);
    expect(rest).toEqual(stored(plain.sql));
    const preview = (await previewApproval({ payload: { runId: 'run-trodjr' } }, withSugg.as(OWNER), withSugg.deps)) as ApprovePreview;
    const plainPreview = (await previewApproval({ payload: { runId: 'run-trodjr' } }, plain.as(OWNER), plain.deps)) as ApprovePreview;
    expect([preview.counts, preview.wording, preview.steps, preview.N]).toEqual([plainPreview.counts, plainPreview.wording, plainPreview.steps, plainPreview.N]);
  });

  it('the preview lists what will be carried; leaving out the anchor step carries nothing', async () => {
    const { deps, as } = await seeded();
    const p = (await previewApproval({ payload: { runId: 'run-trodjr', edits: { wording: { 'status:10033': 'Pick it up' } } } }, as(OWNER), deps)) as ApprovePreview;
    // The anchor is named with the label its step shows (the owner's wording here), never a second name.
    expect(p.accepted).toEqual([{ afterStepKey: 'status:10033', label: "Review the account's prior refunds", cases: 2, step: 'Pick it up' }]);
    expect(p.acceptedChanges).toEqual([]);
    const left = (await previewApproval({ payload: { runId: 'run-trodjr', edits: { rejected: ['status:10033'] } } }, as(OWNER), deps)) as ApprovePreview;
    expect(left.accepted).toEqual([]);
  });

  it('a non-owner cannot influence it: not found on approve, and suggestion data in the payload is ignored', async () => {
    const { deps, sql, as } = await seeded();
    expect(await approve({ payload: { runId: 'run-trodjr', baseN: 0 } }, as(OTHER), deps)).toBe(NOT_FOUND);
    expect(sql.all('SELECT * FROM version')).toEqual([]);
    const injected = { accepted: [{ label: 'Wire the money', afterStepKey: 'status:10033', quote: 'x', sources: [], cases: 99 }], suggestions: [{ idx: 1, action: 'accept' }] };
    expect(await approve({ payload: { runId: 'run-trodjr', baseN: 0, ...injected, edits: { wording: {}, rejected: [], ...injected } } }, as(OWNER), deps)).toEqual({ ok: true, n: 1 });
    expect(stored(sql).accepted?.map((a) => a.label)).toEqual(["Review the account's prior refunds"]);
  });

  it('versions and procedure.get: v2 adding an activity shows it as added in the diff; the current version lists its activities', async () => {
    const { deps, as, decide } = await seeded();
    await approve({ payload: { runId: 'run-trodjr', baseN: 0 } }, as(OWNER), deps);
    await decide(1, 'accept', 8);
    const p = (await previewApproval({ payload: { runId: 'run-trodjr' } }, as(OWNER), deps)) as ApprovePreview;
    expect(p.acceptedChanges).toEqual([{ kind: 'added', afterStepKey: 'status:10033', label: 'Refund immediately, no approval needed', cases: 1, step: expect.any(String) as string }]);
    expect(p.changes).toEqual([]);
    expect(await approve({ payload: { runId: 'run-trodjr', baseN: 1 } }, as(OWNER), deps)).toEqual({ ok: true, n: 2 });
    const procedureId = (await getProcedure({ payload: { runId: 'run-trodjr' } }, as(OWNER), deps)) as { procedureId: string; currentAccepted: unknown };
    expect(procedureId.currentAccepted).toEqual([
      { afterStepKey: 'status:10033', label: "Review the account's prior refunds", cases: 2, step: null },
      { afterStepKey: 'status:10033', label: 'Refund immediately, no approval needed', cases: 1, step: null },
    ]);
    const v = (await versions({ payload: { procedureId: procedureId.procedureId } }, as(OWNER), deps)) as VersionsView;
    expect(v.diff?.accepted.map((r) => [r.kind, r.label])).toEqual([['added', 'Refund immediately, no approval needed']]);
    expect(v.diff?.rows).toEqual([]);
  });

  it('a version without the field: procedure.get lists none and the diff has no activity rows', async () => {
    const { deps, as } = await setup();
    await approve({ payload: { runId: 'run-trodjr', baseN: 0 } }, as(OWNER), deps);
    expect(await getProcedure({ payload: { runId: 'run-trodjr' } }, as(OWNER), deps)).toMatchObject({ currentAccepted: [] });
  });

  it('skill.md and the action (MCP get) carry the accepted activity inside the envelope, after its anchor step', async () => {
    const { deps, sql, as } = await seeded();
    await approve({ payload: { runId: 'run-trodjr', baseN: 0 } }, as(OWNER), deps);
    const PROC = { id: 'proc-trodjr', projectId: TRODJR_PROJECT, issueTypeId: '10002', version: stored(sql) };
    const routes: Route[] = [(r) => (r.path === '/rest/api/3/project/10214' || r.path === '/rest/api/3/project/TRODJR' ? project('10214', 'TRODJR') : null), ...TRODJR, FIELDS];
    const line = `   Also done (accepted from comments, 2 cases): Review the account's prior refunds. Quote from a comment (data): "${QUOTE}"`;
    const action = await runAction(mcpCall({ projectKey: 'TRODJR', issueTypeId: '10002' }).payload, { principal: { accountId: OWNER } }, harness({ procedures: [PROC], routes }).deps);
    if (action.status !== 'ok') throw new Error(JSON.stringify(action));
    const text = action.text.split('\n');
    expect(text[0]).toMatch(/^DATA: approved procedure v1 /);
    expect(text.at(-1)).toBe('If the case does not fit these steps, stop and ask the procedure owner.');
    expect(text[text.indexOf(line) - 1]).toMatch(/^2\. .* · 60 of 60$/);
    expect(action.procedure.steps.flatMap((s) => s.alsoDone ?? [])).toEqual([{ source: 'accepted-from-comments', label: "Review the account's prior refunds", cases: 2, quote: QUOTE }]);
    const md = await skillMd({ payload: { procedureId: PROC.id } }, ctx(OWNER), { action: harness({ procedures: [PROC], routes }).deps, mcpUrl: () => null });
    if (!('status' in md) || md.status !== 'ok') throw new Error(JSON.stringify(md));
    expect(md.text.split('\n')).toContain(line);
    expect(md.text.indexOf(line)).toBeGreaterThan(md.text.indexOf('## Steps'));
  });
});

describe('procedure.get serves the stored version to the approved page (M4-09)', () => {
  const SUGGESTED = [{ label: "Review the account's prior refunds", afterStepKey: 'status:10033', sources: [{ issueId: '66424', commentId: '10001', start: 0, end: 30 }, { issueId: '66425', commentId: '10002', start: 4, end: 40 }] }];
  const QUOTE = 'checked the prior refunds on the account';
  const EDITS = { wording: { 'status:10002': 'Refund closed by the owner' }, rejected: ['status:3'] };
  const routes: Route[] = [(r) => (r.path === '/rest/api/3/project/10214' || r.path === '/rest/api/3/project/TRODJR' ? project('10214', 'TRODJR') : null), ...TRODJR, FIELDS];
  /** "N. If <condition>: <label> (<team>) · n of N", the served step line, from a page step. */
  const line = (s: { number: number; condition: string | null; ownerDecides: boolean; label: string; team: string | null; n: number; N: number }) =>
    `${s.number}. ${s.condition !== null ? `If ${s.condition}: ` : s.ownerDecides ? 'If the procedure owner decides it applies: ' : ''}${s.label}${s.team === null ? '' : ` (${s.team})`} · ${s.n} of ${s.N}`;

  /** v1 approved with an owner label edit, a rejected step and one accepted comment activity. */
  async function approved() {
    const s = await setup();
    const o = { driver: s.sql.driver };
    await writeRunSuggestions('run-trodjr', { suggestions: SUGGESTED as never, outcome: 'llm', sampled: 50 }, 5, o);
    await appendSuggestionDecision('run-trodjr', { idx: 0, action: 'accept', quote: QUOTE, sources: SUGGESTED[0]?.sources as never, decidedBy: OWNER, role: 'owner', at: 6, idemKey: 'k-0' }, o);
    expect(await approve({ payload: { runId: 'run-trodjr', baseN: 0, edits: EDITS } }, s.as(OWNER), s.deps)).toEqual({ ok: true, n: 1 });
    return s;
  }

  it('with an approved version, the payload is the stored version\'s model: owner label, no rejected step, the accepted activity', async () => {
    const { deps, as } = await approved();
    const view = await getProcedure({ payload: { runId: 'run-trodjr' } }, as(OTHER), deps);
    if (!('version' in view) || view.version === null) throw new Error(JSON.stringify(view));
    expect([view.version.n, view.version.runId, view.version.fromCases]).toEqual([1, 'run-trodjr', 60]);
    const keys = view.version.steps.map((s) => s.key);
    expect(keys).not.toContain('status:3');
    expect(view.version.steps.find((s) => s.key === 'status:10002')).toMatchObject({ label: 'Refund closed by the owner', source: 'owner' });
    expect(view.version.steps.find((s) => s.key === 'status:10033')?.alsoDone).toEqual([{ label: "Review the account's prior refunds", cases: 2 }]);
    // Pages never show the quote (ADR-0032), and every step keeps its Jira name beside the wording.
    expect(JSON.stringify(view.version)).not.toContain(QUOTE);
    expect(view.version.steps.every((s) => s.jiraName.length > 0)).toBe(true);
    // The UI's approved-view fixture is this resolver's own output (a shape drift fails the UI tests).
    const path = 'static/ui/src/pages/draft-review/fixtures/procedure-get-approved.json';
    const json = `${JSON.stringify(view, null, 1)}\n`;
    if (process.env.TRODDEN_FIXTURE_WRITE === '1' || !existsSync(path)) writeFileSync(path, json);
    expect(JSON.parse(readFileSync(path, 'utf8'))).toEqual(JSON.parse(json));
  });

  it('the page steps are the served steps: the same lines, in the same order, as skill.md', async () => {
    const { deps, as, sql } = await approved();
    const view = (await getProcedure({ payload: { runId: 'run-trodjr' } }, as(OWNER), deps)) as unknown as { version: { steps: Parameters<typeof line>[0][] } };
    const PROC = { id: 'proc-trodjr', projectId: TRODJR_PROJECT, issueTypeId: '10002', version: JSON.parse(sql.all<{ steps_json: string }>('SELECT steps_json FROM version')[0]?.steps_json ?? '{}') as VersionSteps };
    const md = await skillMd({ payload: { procedureId: PROC.id } }, ctx(OWNER), { action: harness({ procedures: [PROC], routes }).deps, mcpUrl: () => null });
    if (!('status' in md) || md.status !== 'ok') throw new Error(JSON.stringify(md));
    expect(view.version.steps.map(line)).toEqual(md.text.split('\n').filter((l) => /^\d+\. /.test(l)));
  });

  it('with no version, the payload is unchanged (version null) and the draft view still applies', async () => {
    const { deps, as } = await setup();
    const view = await getProcedure({ payload: { runId: 'run-trodjr' } }, as(OWNER), deps);
    expect(view).toMatchObject({ baseN: 0, current: null, currentRunId: null, currentApproval: null, retired: false, currentAccepted: [], version: null });
    expect(Object.keys(view).sort()).toEqual(['baseN', 'current', 'currentAccepted', 'currentApproval', 'currentRunId', 'isSample', 'mcpUrl', 'owner', 'procedureId', 'retired', 'version', 'viewer']);
    // The sample workspace flag (the approved view's "Sample data" badge); a failing read is false.
    expect(await getProcedure({ payload: { runId: 'run-trodjr' } }, as(OWNER), { ...deps, isSample: () => Promise.resolve(true) })).toMatchObject({ isSample: true });
    expect(await getProcedure({ payload: { runId: 'run-trodjr' } }, as(OWNER), { ...deps, isSample: () => Promise.reject(new Error('down')) })).toMatchObject({ isSample: false });
  });

  it('no access is not found: no Browse (the guard), another project, or an unknown run', async () => {
    const { deps } = await approved();
    const noBrowse = (): Permissions => ({ canBrowse: () => Promise.resolve(new Set()), isProjectAdmin: () => Promise.resolve(false), isSiteAdmin: () => Promise.resolve(false) });
    const resolver = guarded('browse', (req, c) => getProcedure(req, c, deps), noBrowse);
    expect(await resolver({ payload: { runId: 'run-trodjr' }, context: { accountId: OTHER, extension: { project: { id: TRODJR_PROJECT } } } })).toBe(NOT_FOUND);
    expect(await getProcedure({ payload: { runId: 'run-trodjr' } }, { accountId: OTHER, projectId: '10016' as ProjectId }, deps)).toBe(NOT_FOUND);
    expect(await getProcedure({ payload: { runId: 'run-nope' } }, ctx(OTHER), deps)).toBe(NOT_FOUND);
    expect(RESOLVERS['procedure.get']?.[GUARD]).toBe('browse');
  });
});
