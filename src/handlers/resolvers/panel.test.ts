import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { fixture, replay, type Recorded } from '../../adapters/jira/replay';
import { sqliteDb } from '../../adapters/sql/sqlite.testkit';
import type { Draft } from '../../domain/draft';
import type { AccountId, IssueId, IssueTypeId, ProjectId } from '../../domain/ids';
import { buildVersionSteps, type VersionSteps } from '../../domain/procedure/version';
import { GUARD, NOT_FOUND } from '../guard';
import { RESOLVERS } from './index';
import { getPanel, type PanelDeps, type PanelView } from './panel';

vi.mock('@forge/api', () => ({ default: {}, assumeTrustedRoute: (p: string) => p, route: () => '' }));
vi.mock('@forge/sql', () => ({ sql: {}, migrationRunner: {} }));
vi.mock('@forge/events', () => ({ Queue: class {} }));
vi.mock('@forge/kvs', () => ({ kvs: {} }));

const PROJECT = '10214' as ProjectId;
const TASK = '10002' as IssueTypeId;
const ISSUE = '66424' as IssueId; // TRODJR-1
const VIEWER = 'acc-01' as AccountId;
const READER = 'acc-03';
const ctx = { accountId: VIEWER, projectId: PROJECT, issueId: ISSUE, issueTypeId: TASK };

/** v1 of the recorded TRODJR run (M0-03 → fixtures/runs), with one owner rewording. */
function trodjrV1(): VersionSteps {
  const { draft } = JSON.parse(readFileSync('fixtures/runs/TRODJR-run-result.json', 'utf8')) as { draft: Draft };
  const built = buildVersionSteps(draft, { wording: { 'status:10033': 'Pick it up' }, rejected: [] });
  if (!built.ok) throw new Error(built.error);
  return built.steps;
}

const statusShape = (id: string): { id: string; name: string } => {
  const types = fixture('M1-03-project-statuses.json').body as { id: string; statuses: { id: string; name: string }[] }[];
  return types.find((t) => t.id === TASK)?.statuses.find((s) => s.id === id) ?? { id, name: `Unlisted ${id}` };
};

/**
 * `GET /issue/{id}?fields=…&expand=changelog` for TRODJR-1. This exact call is not recorded, so its
 * body is composed from recordings of the same objects: the issue from `P1-search-max100.json`
 * (fields `status`, `issuetype`, the Team option), the first `histories` from
 * `P3-changelog-TRODJR-1.json` (the objects Jira embeds under `changelog.histories`) and the status
 * from `M1-03-project-statuses.json`; the Team field's name ("TRODJR Team") is the `field` the P3 history
 * items carry. UNRECORDED: `fields.project` (`{ id }` only is read) and the `names` map's shape
 * (`expand=names`: field ID → name).
 * `transitions` (`expand=transitions`, BL-01 M2-GATE) are the recorded transition objects of
 * `fixtures/sample-schema/A5.asUser.run1.json` (`GET /issue/{key}/transitions`, as the user), each
 * re-targeted `to` a TRODJR status from M1-03: by default the one into Done.
 */
const A5 = JSON.parse(readFileSync('fixtures/sample-schema/A5.asUser.run1.json', 'utf8')) as { calls: { path: string; body: { transitions?: Record<string, unknown>[] } }[] };
const RECORDED_TRANSITIONS = A5.calls.find((c) => c.path.endsWith('/transitions') && c.body.transitions !== undefined)?.body.transitions ?? [];
const transitionsTo = (ids: readonly string[]) => ids.map((id, i) => ({ ...RECORDED_TRANSITIONS[i % RECORDED_TRANSITIONS.length], to: statusShape(id) }));

function issueAt(histories: number, statusId: string, projectId: string = PROJECT, transitions: readonly unknown[] = transitionsTo(['10002'])): Recorded {
  const search = fixture('P1-search-max100.json').body as { issues: { key: string; fields: Record<string, unknown> }[] };
  const issue = search.issues.find((i) => i.key === 'TRODJR-1');
  const values = (fixture('P3-changelog-TRODJR-1.json').body as { values: unknown[] }).values.slice(0, histories);
  return { status: 200, body: { ...issue, fields: { ...issue?.fields, status: statusShape(statusId), project: { id: projectId } }, changelog: { startAt: 0, maxResults: 100, total: values.length, histories: values }, names: { customfield_10888: 'TRODJR Team' }, transitions } };
}

interface Setup {
  version?: VersionSteps | null;
  retiredAt?: number | null;
  reads?: { surface: string; at: number; versionN?: number; issueId?: string; procedureId?: string }[];
  issue?: Recorded | string;
  showNames?: boolean;
}

function setup(o: Setup = {}) {
  const sql = sqliteDb();
  sql.db.exec(`INSERT INTO work_procedure (id, project_id, issue_type_id, owner_account_id, created_by, created_at, retired_at) VALUES ('proc-1', '${PROJECT}', '${TASK}', 'acc-02', 'acc-01', 1, ${o.retiredAt ?? 'NULL'})`);
  const version = o.version === undefined ? trodjrV1() : o.version;
  if (version !== null) sql.db.prepare('INSERT INTO version (id, procedure_id, n, steps_json, approved_by, approved_at, from_cases, run_id, base_n) VALUES (?, ?, 1, ?, ?, 100, 60, ?, 0)').run('v-1', 'proc-1', JSON.stringify(version), 'acc-02', 'run-trodjr');
  for (const [i, r] of (o.reads ?? []).entries()) {
    sql.db.prepare("INSERT INTO audit (id, idem_key, kind, procedure_id, version_n, actor_account_id, data_json, created_at) VALUES (?, ?, 'agent_read', ?, ?, ?, ?, ?)").run(`a${i}`, `read:${i}`, r.procedureId ?? 'proc-1', r.versionN ?? 1, READER, JSON.stringify({ surface: r.surface, issueId: r.issueId ?? ISSUE }), r.at);
  }
  const jira = replay((req) => (req.path.startsWith(`/rest/api/3/issue/${ISSUE}?`) ? (o.issue ?? issueAt(4, '3')) : null));
  const names = vi.fn(() => Promise.resolve(new Map([[READER, 'User acc-03']])));
  const deps: PanelDeps = { client: { driver: sql.driver }, userJira: jira, settings: () => Promise.resolve({ showNames: o.showNames ?? false }), names };
  return { sql, jira, names, deps };
}

const ok = (v: unknown): PanelView => {
  if (typeof v !== 'object' || v === null || !('ok' in v) || v.ok !== true) throw new Error(`not ok: ${JSON.stringify(v)}`);
  return v as PanelView;
};

describe('panel.get budget and access (AC 2)', () => {
  it('exactly 1 Jira call and at most 2 SQL statements; the issue ID comes from the context, never the payload', async () => {
    const s = setup({ reads: [{ surface: 'action', at: 5_000 }] });
    const view = ok(await getPanel({ payload: { issueId: '66425', projectId: '10016' } }, ctx, s.deps));
    expect(s.jira.calls).toHaveLength(1);
    expect(s.jira.calls[0]?.path).toMatch(/^\/rest\/api\/3\/issue\/66424\?fields=status,issuetype,project,created&expand=changelog,names,transitions$/);
    expect(s.sql.statements.length).toBeLessThanOrEqual(2);
    expect(view.versionN).toBe(1);
    expect(view.position?.current).toBe('status:3');
    expect(view.steps.map((st) => [st.key, st.label])).toEqual([
      ['status:10032', null],
      ['status:10033', 'Pick it up'],
      ['status:3', 'In Progress'],
      ['status:10002', 'Done'], // named by its transition in the same read (BL-01, M2-GATE)
    ]);
    expect(view.position?.applicable.indexOf('status:3' as never)).toBe(2); // "step 3 of 4"
    expect(view.status).toEqual({ id: '3', name: 'In Progress' });
  });

  it('no BROWSE (recorded 404) → not found, identical to a missing issue; nothing else is returned', async () => {
    expect(await getPanel({}, ctx, setup({ issue: 'P7-issue-in-project-without-browse.json' }).deps)).toBe(NOT_FOUND);
    expect(await getPanel({}, ctx, setup({ issue: 'P7-issue-nonexistent.json' }).deps)).toBe(NOT_FOUND);
  });

  it('an issue outside the context project → not found; a context without an issue → not found with no calls', async () => {
    expect(await getPanel({}, ctx, setup({ issue: issueAt(4, '3', '10016') }).deps)).toBe(NOT_FOUND);
    const s = setup();
    expect(await getPanel({ payload: { issueId: ISSUE } }, { accountId: VIEWER, projectId: PROJECT }, s.deps)).toBe(NOT_FOUND);
    expect(s.jira.calls).toHaveLength(0);
  });

  it('carries the kill switch for the paused notice (M4-07) in the same 1 Jira call; a failed KVS read → off', async () => {
    const s = setup();
    expect(ok(await getPanel({ payload: {} }, ctx, s.deps)).killSwitch).toBe(false);
    expect(ok(await getPanel({ payload: {} }, ctx, { ...s.deps, killSwitch: () => Promise.resolve(true) })).killSwitch).toBe(true);
    expect(ok(await getPanel({ payload: {} }, ctx, { ...s.deps, killSwitch: () => Promise.reject(new Error('kvs down')) })).killSwitch).toBe(false);
    expect(s.jira.calls).toHaveLength(3);
  });

  it('is registered behind the issue_browse guard, which needs the signed issue context', async () => {
    const fn = RESOLVERS['panel.get'];
    expect(fn?.[GUARD]).toBe('issue_browse');
    expect(await fn?.({ context: { accountId: VIEWER, extension: { project: { id: PROJECT } } }, payload: { issueId: ISSUE } })).toBe(NOT_FOUND);
  });
});

describe('panel.get step names (BL-01, M2-GATE: four steps showed "Status 10421")', () => {
  it('names every step whose status is current or a transition target, still in 1 Jira call and ≤ 2 SQL', async () => {
    const s = setup({ issue: issueAt(4, '3', PROJECT, transitionsTo(['10032', '10033', '10002'])) });
    const view = ok(await getPanel({}, ctx, s.deps));
    expect(view.steps.map((st) => [st.key, st.label])).toEqual([
      ['status:10032', 'Backlog'],
      ['status:10033', 'Pick it up'], // owner wording still wins
      ['status:3', 'In Progress'],
      ['status:10002', 'Done'],
    ]);
    expect(s.jira.calls).toHaveLength(1);
    expect(s.sql.statements.length).toBeLessThanOrEqual(2);
  });

  it('a status that is neither current nor a transition target keeps the null label (the "Status <id>" fallback)', async () => {
    const view = ok(await getPanel({}, ctx, setup({ issue: issueAt(4, '3', PROJECT, []) }).deps));
    expect(view.steps.map((st) => st.label)).toEqual([null, 'Pick it up', 'In Progress', null]);
  });

  it('reads the recorded global transitions of the sample workflow: every status is named', async () => {
    const issue = issueAt(4, '3', PROJECT, RECORDED_TRANSITIONS);
    const s = setup({ issue });
    const { readPanelIssue } = await import('../../adapters/jira/panelIssue');
    const read = await readPanelIssue(s.jira, ISSUE, []);
    expect(read?.statusNames).toEqual({ '10303': 'TSPK Triage', '10304': 'TSPK Finance approval', '10305': 'TSPK Legal check', '10306': 'TSPK Refund issued', '10307': 'TSPK Customer notified', '10308': 'TSPK Closed', '3': 'In Progress' });
  });
});

describe('panel.get agent reads and privacy (AC 3)', () => {
  it('shows the latest agent_read row with surface, time and version; names off → no display name in the payload', async () => {
    const s = setup({ reads: [{ surface: 'mcp', at: 1_000 }, { surface: 'action', at: 9_000 }, { surface: 'skill_md', at: 99_000, issueId: '66425' }] });
    const view = ok(await getPanel({}, ctx, s.deps));
    expect(view.lastAgentRead).toEqual({ at: 9_000, surface: 'action', versionN: 1 });
    expect(JSON.stringify(view)).not.toContain('User acc-03');
    expect(JSON.stringify(view)).not.toContain(READER);
    expect(s.names).not.toHaveBeenCalled();
    expect(s.jira.calls).toHaveLength(1);
  });

  it('names on → the reader is named ("for {name}"), at the cost of one name lookup', async () => {
    const s = setup({ reads: [{ surface: 'skill_md', at: 9_000 }], showNames: true });
    expect(ok(await getPanel({}, ctx, s.deps)).lastAgentRead).toEqual({ at: 9_000, surface: 'skill_md', versionN: 1, onBehalf: 'User acc-03' });
    expect(s.names).toHaveBeenCalledWith([READER]);
  });

  it('no read for this item → null; a read of another procedure is not shown', async () => {
    expect(ok(await getPanel({}, ctx, setup().deps)).lastAgentRead).toBeNull();
    expect(ok(await getPanel({}, ctx, setup({ reads: [{ surface: 'action', at: 1, procedureId: 'proc-old' }] }).deps)).lastAgentRead).toBeNull();
  });
});

describe('panel.get states', () => {
  it('a procedure without a version: versionN null, no position', async () => {
    const view = ok(await getPanel({}, ctx, setup({ version: null }).deps));
    expect(view).toMatchObject({ procedureId: 'proc-1', versionN: null, retired: false, position: null, steps: [] });
  });

  it('retired after its version: retired, no version', async () => {
    expect(ok(await getPanel({}, ctx, setup({ retiredAt: 200 }).deps))).toMatchObject({ versionN: null, retired: true, position: null });
  });

  it('a work type without a procedure: procedureId null (the display condition normally hides the panel)', async () => {
    const s = setup();
    const view = ok(await getPanel({}, { ...ctx, issueTypeId: '10003' as IssueTypeId }, s.deps));
    expect(view).toMatchObject({ procedureId: null, versionN: null });
    expect(s.jira.calls).toHaveLength(1);
  });

  it('an unknown status → unknownActivity with the live status name, no skipped steps', async () => {
    const view = ok(await getPanel({}, ctx, setup({ issue: issueAt(4, '10099') }).deps));
    expect(view.position?.unknownActivity).toBe('status:10099');
    expect(view.position?.skipped).toEqual([]);
    expect(view.status.id).toBe('10099');
  });

  it("asks Jira for the version's rule fields and applies a rule step before the item reaches it", async () => {
    const v = trodjrV1();
    const ruled: VersionSteps = { ...v, branches: v.branches.map((b) => ({ kind: 'rule', step: b.step, activityId: b.activityId, decisionPoints: b.decisionPoints, rule: { fieldId: 'customfield_10888', op: 'eq', value: '10646' }, support: { n: 30, N: 30 }, counterExamples: { matchedSkipped: [], tookUnmatched: [] }, evidenceKeys: [] }) as never) };
    const s = setup({ version: ruled, issue: issueAt(2, '10033') });
    const view = ok(await getPanel({}, ctx, s.deps));
    expect(s.jira.calls[0]?.path).toContain('fields=status,issuetype,project,created,customfield_10888&');
    expect(view.position).toMatchObject({ current: 'status:10033', completed: ['status:10032'], applicable: ['status:10032', 'status:10033', 'status:3', 'status:10002'] });
    // The "because" line, named as the viewer from the same read: field name from `names`, value from the option.
    const branch = view.steps.find((st) => st.key === 'status:3');
    expect(branch).toMatchObject({ because: [{ field: 'TRODJR Team', value: 'QA', op: 'eq', threshold: null }], ownerDecides: false, support: { n: 30, N: 30 } }); // the rule's own cases, as served (orderSteps), not the run's 60
    expect(view.steps.find((st) => st.key === 'status:10033')?.because).toBeNull();
    expect(s.jira.calls).toHaveLength(1);
  });

  it('at an untaken owner-decides split, Next lists each arm: the split step and the next applicable step', async () => {
    const view = ok(await getPanel({}, ctx, setup({ issue: issueAt(2, '10033') }).deps));
    expect(view.position?.current).toBe('status:10033');
    // Each option is counted "taken of reached" from the recorded run's DFG edges (TRODJR: 10033 → 3 and 10033 → 10002).
    const edges = Object.fromEntries((trodjrV1().graph?.edges ?? []).filter((e) => e.from === 'status:10033').map((e) => [e.to, e.cases]));
    expect(view.split?.reached).toBe(60);
    expect(view.split?.options.map((o) => [o.step.key, o.step.ownerDecides, o.taken])).toEqual([['status:3', true, edges['status:3']], ['status:10002', false, edges['status:10002']]]);
    expect(edges['status:3']).toBeGreaterThan(0);
    expect(ok(await getPanel({}, ctx, setup().deps)).split).toBeNull(); // already through the split
  });

  it('an owner-decides split carries no because line; a failing agent-read statement is the Partial state', async () => {
    const s = setup();
    const failing = { ...s.deps, client: { driver: { prepare: (q: string) => (/FROM audit/.test(q) ? { bindParams: () => ({ execute: () => Promise.reject(new Error('sql down')) }) } : s.deps.client.driver?.prepare(q)) } } } as PanelDeps;
    const view = ok(await getPanel({}, ctx, failing));
    expect(view.steps.find((st) => st.key === 'status:3')).toMatchObject({ ownerDecides: true, because: null });
    expect(view).toMatchObject({ versionN: 1, readsError: true, lastAgentRead: null });
  });
});

describe('panel.get accepted comment activities (ADR-0032)', () => {
  const ACCEPTED = { label: "Review the account's prior refunds", afterStepKey: 'status:10033', quote: 'q', sources: [{ issueId: '66424', commentId: '1', start: 0, end: 1 }], cases: 5 };

  it('lists the activity under its anchor step (label and distinct cases, no quote); steps, position and the budget are unchanged', async () => {
    const plain = setup();
    const s = setup({ version: { ...trodjrV1(), accepted: [ACCEPTED] } as unknown as VersionSteps });
    const view = ok(await getPanel({}, ctx, s.deps));
    const before = ok(await getPanel({}, ctx, plain.deps));
    expect(view.steps.find((st) => st.key === 'status:10033')?.alsoDone).toEqual([{ label: ACCEPTED.label, cases: 5 }]);
    expect(view.steps.filter((st) => st.alsoDone !== undefined)).toHaveLength(1);
    expect(view.steps.map((st) => ({ ...st, alsoDone: undefined }))).toEqual(before.steps.map((st) => ({ ...st, alsoDone: undefined })));
    expect(view.position).toEqual(before.position);
    expect(JSON.stringify(view)).not.toContain('"quote"');
    expect(s.jira.calls).toHaveLength(1);
  });

  it('a version without the field: no step carries alsoDone', async () => {
    expect(ok(await getPanel({}, ctx, setup().deps)).steps.some((st) => 'alsoDone' in st)).toBe(false);
  });
});
