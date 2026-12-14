import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { canBrowse } from '../../adapters/permissions';
import { fixture, replay, TRODJR, TRODJR_PROJECT, type Recorded, type Route } from '../../adapters/jira/replay';
import { memoryLeaseStore } from '../../adapters/sql/pipeline.fakes';
import { memoryRunStore } from '../../adapters/sql/runs.fake';
import type { AttributeValue, Case } from '../../domain/history';
import type { AccountId, ProjectId } from '../../domain/ids';
import { makeCase } from '../../domain/mining/testkit';
import { collectRun, resultFor } from '../consumers/discovery-collect';
import { labelRun } from '../consumers/discovery-label';
import { GUARD, guarded, NOT_FOUND } from '../guard';
import { start } from './discovery';
import { EVIDENCE_PAGE, getDraft, getEvidence, labelInfo, storedLabels, type DraftDeps, type DraftGet, type Evidence } from './draft';
import { RESOLVERS } from './index';

vi.mock('@forge/api', () => ({ default: {}, assumeTrustedRoute: (p: string) => p }));
vi.mock('@forge/sql', () => ({ sql: {}, migrationRunner: {} }));
vi.mock('@forge/events', () => ({ Queue: class {} }));
vi.mock('@forge/kvs', () => ({ kvs: {} }));

const ctx = { accountId: 'acc-01' as AccountId, projectId: TRODJR_PROJECT as ProjectId };
const FIELDS: Route = (r) => (r.path === '/rest/api/3/field' ? 'P8-fields.json' : null);
const USER_BULK: Route = (r) => (r.path === '/rest/api/3/issue/bulkfetch' ? 'M2-07-issue-bulkfetch-as-user.json' : null);
const APP_BULK: Route = (r) => (r.path === '/rest/api/3/issue/bulkfetch' ? 'M2-07-issue-bulkfetch-as-app.json' : null);

/** View-model fixtures for the UI (static/ui/src/pages/draft-review): the resolver's own output. */
const FIXTURES = 'static/ui/src/pages/draft-review/fixtures';
function matchesFixture(name: string, payload: DraftGet): void {
  const path = `${FIXTURES}/${name}.json`;
  const json = `${JSON.stringify(payload, null, 1)}\n`;
  if (process.env.TRODDEN_FIXTURE_WRITE === '1' || !existsSync(path)) writeFileSync(path, json);
  expect(JSON.parse(readFileSync(path, 'utf8'))).toEqual(JSON.parse(json));
}

function deps(over: Partial<DraftDeps> = {}) {
  const store = memoryRunStore();
  const userJira = replay(...TRODJR, FIELDS, USER_BULK);
  const appJira = replay(...TRODJR, FIELDS, APP_BULK);
  const d: DraftDeps = { store, userJira, appJira, isSample: () => Promise.resolve(false), log: () => undefined, ...over };
  return { d, store, userJira, appJira };
}

/** The recorded TRODJR run end to end: discovery.start → collect → label, into the memory store. */
async function trodjrRun(d: DraftDeps): Promise<string> {
  const page = { store: d.store, userJira: d.userJira, appJira: d.appJira, canStart: () => Promise.resolve(true), enqueue: () => Promise.resolve(), migrated: () => Promise.resolve({ state: 'ready' as const, applied: [] }), now: () => 1_000 };
  const { runId } = (await start({ payload: { issueTypeId: '10002' } }, ctx, page)) as { runId: string };
  const pipeline = { store: d.store, jira: replay(...TRODJR, FIELDS), lease: { store: memoryLeaseStore() }, enqueue: () => Promise.resolve(), log: () => undefined };
  expect(await collectRun(runId, pipeline)).toBe('collected');
  expect(await labelRun(runId, pipeline)).toBe('drafted');
  return runId;
}

const stable = (p: DraftGet | typeof NOT_FOUND, runId: string): DraftGet => {
  if (p === NOT_FOUND) throw new Error('not found');
  return JSON.parse(JSON.stringify(p).split(runId).join('run-1')) as DraftGet;
};

describe('draft.get on the recorded TRODJR run', () => {
  it('returns the spine with names resolved now, the owner-decides branch, the label source and the range', async () => {
    const { d } = deps();
    const runId = await trodjrRun(d);
    const res = stable(await getDraft({ payload: { runId } }, ctx, d), runId);
    if (res.result?.kind !== 'draft') throw new Error(String(res.result?.kind));
    expect(res.state).toBe('drafted');
    expect(res.label).toEqual({ source: 'deterministic', fallback: null });
    expect(res.result.steps.map((s) => [s.name, s.n, s.N, s.branch])).toEqual([
      ['Backlog', 60, 60, false],
      ['Selected for Development', 60, 60, false],
      ['Done', 60, 60, false],
      ['In Progress', 30, 60, true],
    ]);
    expect(res.result.branches).toEqual([{ id: 'branch:status:3', step: 'status:3', stepName: 'In Progress', from: ['status:10033'], otherwise: { id: 'branch:status:3:otherwise', n: 30, N: 60 }, kind: 'owner-decides', taken: 30, of: 60 }]);
    expect(res.range).not.toBeNull();
    expect(res.range?.from).toBeLessThanOrEqual(res.range?.to ?? 0);
    matchesFixture('draft-get-trodjr', res);
  });

  it('hides the date range for sample data', async () => {
    const { d } = deps({ isSample: () => Promise.resolve(true) });
    const runId = await trodjrRun(d);
    const res = stable(await getDraft({ payload: { runId } }, ctx, d), runId);
    expect(res.isSample).toBe(true);
    expect(res.range).toBeNull();
  });

  it('answers "not found" for another project, a missing run or a malformed ID', async () => {
    const { d } = deps();
    const runId = await trodjrRun(d);
    expect(await getDraft({ payload: { runId } }, { ...ctx, projectId: '10016' as ProjectId }, d)).toBe(NOT_FOUND);
    expect(await getDraft({ payload: { runId: 'missing' } }, ctx, d)).toBe(NOT_FOUND);
    expect(await getDraft({ payload: { runId: 42 } }, ctx, d)).toBe(NOT_FOUND);
    expect(await getDraft({ payload: { runId, projectId: '10016' } }, { accountId: ctx.accountId }, d)).toBe(NOT_FOUND);
  });

  it('with no BROWSE returns "not found" and names nobody (recorded permissions/check denial)', async () => {
    const { d } = deps();
    const runId = await trodjrRun(d);
    const denied = fixture('permissions-check-denied.json');
    const perms = { canBrowse: (ids: readonly ProjectId[]) => canBrowse(ids, { transport: () => Promise.resolve({ status: denied.status, json: () => Promise.resolve(denied.body) }) }), isProjectAdmin: () => Promise.resolve(false), isSiteAdmin: () => Promise.resolve(false) };
    const resolver = guarded('browse', (req, c) => getDraft(req, c, d), () => perms);
    const res = await resolver({ payload: { runId }, context: { accountId: 'acc-01', extension: { project: { id: TRODJR_PROJECT } } } });
    expect(res).toBe(NOT_FOUND);
    expect(JSON.stringify(res)).not.toMatch(/acc-|owner|account/i);
    expect(RESOLVERS['draft.get']?.[GUARD]).toBe('browse');
    expect(RESOLVERS['draft.evidence']?.[GUARD]).toBe('browse');
  });
});

describe('draft.evidence (recorded issue bulkfetch as user and as app)', () => {
  it('lists only issues the user can see; hidden and deleted are counted, and n of N is unchanged', async () => {
    const { d, userJira, appJira } = deps();
    const runId = await trodjrRun(d);
    const done = 'status:10002';
    const res = (await getEvidence({ payload: { runId, stepKey: done, page: 2 } }, ctx, d)) as Evidence;
    expect(res).not.toBe(NOT_FOUND);
    expect([res.n, res.N, res.total, res.page, res.pages]).toEqual([60, 60, 60, 2, 3]);
    // The user recording returns TRODJR-58..60; the app recording also finds TRODJR-57 (66480).
    expect(res.items.map((i) => i.key)).toEqual(['TRODJR-58', 'TRODJR-59', 'TRODJR-60']);
    expect(res.items.every((i) => i.summary.startsWith('TRODJR spike case'))).toBe(true);
    expect(res.hidden).toBe(1);
    expect(res.deleted).toBe(EVIDENCE_PAGE - 4);
    expect(JSON.stringify(res)).not.toContain('66480');
    // One call as the user for the page; one as the app for only the IDs the user did not get.
    const userBulk = userJira.calls.filter((c) => c.path === '/rest/api/3/issue/bulkfetch');
    const appBulk = appJira.calls.filter((c) => c.path === '/rest/api/3/issue/bulkfetch');
    expect(userBulk).toHaveLength(1);
    expect(appBulk).toHaveLength(1);
    const asked = (c: (typeof userBulk)[number]) => (c.body as { issueIdsOrKeys: string[] }).issueIdsOrKeys;
    expect(asked(userBulk[0] as (typeof userBulk)[number])).toHaveLength(EVIDENCE_PAGE);
    expect(asked(appBulk[0] as (typeof appBulk)[number])).toHaveLength(EVIDENCE_PAGE - 3);
  });

  it('reads the target from the stored run only: unknown targets, other projects and bad pages', async () => {
    const { d } = deps();
    const runId = await trodjrRun(d);
    expect(await getEvidence({ payload: { runId, stepKey: 'status:999' } }, ctx, d)).toBe(NOT_FOUND);
    expect(await getEvidence({ payload: { runId, ruleId: 'branch:status:999' } }, ctx, d)).toBe(NOT_FOUND);
    expect(await getEvidence({ payload: { runId } }, ctx, d)).toBe(NOT_FOUND);
    expect(await getEvidence({ payload: { runId, stepKey: 'status:10002' } }, { ...ctx, projectId: '10016' as ProjectId }, d)).toBe(NOT_FOUND);
    const owner = (await getEvidence({ payload: { runId, ruleId: 'branch:status:3', page: 99 } }, ctx, d)) as Evidence;
    expect([owner.n, owner.N, owner.page, owner.total, owner.counter]).toEqual([30, 60, 0, 30, null]);
    const rest = (await getEvidence({ payload: { runId, ruleId: 'branch:status:3:otherwise' } }, ctx, d)) as Evidence;
    expect([rest.n, rest.N, rest.total]).toEqual([30, 60, 30]);
  });
});

// ---------------------------------------------------------------------------------------------------
// The refund process (M2-02's 9-of-9 rule) through the same resultFor → draft.get path.

const AMOUNT = 'customfield_10071'; // "Amount" in the recorded P8-fields.json
const [OPEN, TRIAGE, FINANCE, ISSUED, LEGAL] = ['10001', '10002', '10003', '10004', '10006'];

/** 50 cases: 9 with amount > 500 take Finance approval; 4 are sent back to Triage; 1 rare path. */
function refundLog(): Case[] {
  const cases: Case[] = [];
  for (let i = 0; i < 50; i++) {
    const amount = i < 9 ? 550 + i * 50 : 100 + (i % 8) * 50;
    const attrs: Record<string, AttributeValue> = { [AMOUNT]: amount };
    const base = [OPEN, TRIAGE, ...(amount > 500 ? [FINANCE] : []), ISSUED];
    const steps = i >= 9 && i < 13 ? [OPEN, TRIAGE, ISSUED, TRIAGE, ISSUED] : i === 49 ? [OPEN, TRIAGE, LEGAL, ISSUED] : base;
    cases.push(makeCase(7000 + i, steps, attrs));
  }
  return cases;
}

/** Status names and LLM wording, both taken from the recorded L2 label-steps probe (fixtures/llm). */
function recordedL2() {
  const rec = JSON.parse(readFileSync('fixtures/llm/L2-label-steps-run1.json', 'utf8')) as {
    request: { messages: { content: string }[] };
    response: { choices: { message: { tool_calls: { function: { arguments: string } }[] } }[] };
  };
  const prompt = rec.request.messages.map((m) => m.content).join('\n');
  const names = [...prompt.matchAll(/- status:(\d+): status name "([^"]+)"/g)].map((m) => ({ id: m[1] as string, name: m[2] as string }));
  const args = rec.response.choices[0]?.message.tool_calls[0]?.function.arguments ?? '{}';
  const wording = new Map((JSON.parse(args) as { steps: { key: string; label: string }[] }).steps.map((s) => [s.key, s.label]));
  return { names, wording };
}

describe('draft.get on the refund log (M2-02 rule) with recorded names and wording', () => {
  it('gives "Amount > 500 → Finance approval · 9 of 9", the exceptions and the LLM label pair', async () => {
    const { names, wording } = recordedL2();
    // The project-statuses response shape (M1-03 recording) carrying the L2-recorded refund statuses.
    const statuses = fixture('M1-03-project-statuses.json');
    const shape = (statuses.body as { statuses: unknown[] }[])[0] ?? {};
    const refundStatuses: Recorded = { status: 200, body: [{ ...shape, statuses: names.map((s) => ({ id: s.id, name: s.name })) }] };
    const user = replay((r) => (/\/project\/\d+\/statuses$/.test(r.path) ? refundStatuses : null), FIELDS, USER_BULK);
    const { d, store } = deps({ userJira: user, appJira: replay(APP_BULK) });
    const procedureId = await store.ensureProcedure(TRODJR_PROJECT, '10002', 'acc-01', 1);
    await store.insertRun({ id: 'run-1', procedureId, startedBy: 'acc-01', at: 1 });
    const result = resultFor(refundLog(), { id: 'run-1', procedureId });
    if (result.kind !== 'draft') throw new Error(result.kind);
    // M2-06's seam: the labeller's wording lands on label.llm; here it is the recorded L2 wording.
    const labelled = { ...result, draft: { ...result.draft, steps: result.draft.steps.map((s) => ({ ...s, label: { ...s.label, llm: wording.get(s.activityId) ?? null } })) } };
    await store.writeResult('run-1', JSON.stringify(labelled), 2);
    for (const [from, to] of [['queued', 'collecting'], ['collecting', 'mining'], ['mining', 'labelling'], ['labelling', 'drafted']] as const) await store.transition('run-1', from, to, 3);
    await store.finishStep('run-1', 'label', { at: 4, outcome: 'llm' });
    const res = stable(await getDraft({ payload: { runId: 'run-1' } }, ctx, d), 'run-1');
    if (res.result?.kind !== 'draft') throw new Error('expected a draft');
    expect(res.label).toEqual({ source: 'llm', fallback: null });
    expect(res.result.steps.map((s) => [s.name, s.llm, s.n])).toEqual([
      ['Open', 'Case opened', 50],
      ['Triage', 'Triage of case', 50],
      ['Refund issued', 'Refund issued to customer', 50],
      ['Finance approval', 'Finance approval step', 9],
    ]);
    expect(res.result.branches).toEqual([
      { id: `branch:status:${FINANCE}`, step: `status:${FINANCE}`, stepName: 'Finance approval', from: [`status:${TRIAGE}`], otherwise: { id: `branch:status:${FINANCE}:otherwise`, n: 41, N: 41 }, kind: 'rule', conditions: [{ fieldId: AMOUNT, field: 'Amount', op: 'gt', value: 500, currency: null }], plain: 'Amount > 500', n: 9, N: 9, counterExamples: 0 },
    ]);
    expect(res.result.rework).toEqual([{ id: `rework:status:${ISSUED}>status:${TRIAGE}`, from: `status:${ISSUED}`, fromName: 'Refund issued', to: `status:${TRIAGE}`, toName: 'Triage', cases: 4, N: 50 }]);
    expect(res.result.outliers).toEqual([expect.objectContaining({ steps: ['Open', 'Triage', 'Legal check', 'Refund issued'], cases: 1, N: 50 })]);
    expect(res.result.steps.find((s) => s.name === 'Triage')?.rework).toBe(4);
    matchesFixture('draft-get-refund', res);
    // M2-06 stores wording in run_label (run_result is write-once): it is overlaid by step key.
    const overlaid = await getDraft({ payload: { runId: 'run-1' } }, ctx, { ...d, labels: () => Promise.resolve(JSON.stringify({ version: 1, labels: { [`status:${TRIAGE}`]: 'Triage the request' } })) });
    if (!('result' in overlaid) || overlaid.result?.kind !== 'draft') throw new Error('expected a draft');
    expect(overlaid.result.steps.map((s) => s.llm)).toEqual(['Case opened', 'Triage the request', 'Refund issued to customer', 'Finance approval step']);
    expect(overlaid.result.steps.map((s) => s.n)).toEqual([50, 50, 50, 9]);
  });
});

describe('draft.get names step teams at read time (ADR-0031, BL-01 7688644657)', () => {
  const CREATEMETA = '/rest/api/3/issue/createmeta/10214/issuetypes/10002?maxResults=200';
  // Shape per the Jira REST reference, not a recording (the dev site was in use; the M2 gate checks it live).
  const meta: Recorded = {
    status: 200,
    body: { startAt: 0, maxResults: 200, total: 1, fields: [{ fieldId: 'customfield_10888', key: 'customfield_10888', name: 'TRODJR Team', schema: { type: 'option', custom: 'com.atlassian.jira.plugin.system.customfieldtypes:select' }, allowedValues: [{ id: '10628', value: 'Support' }, { id: '10630', value: 'Finance approvals' }] }] },
  };

  async function draftWithTeams(createmeta: Recorded) {
    const user = replay(...TRODJR, FIELDS, USER_BULK, (r) => (r.path === CREATEMETA ? createmeta : null));
    const { d, store } = deps({ userJira: user, appJira: replay(APP_BULK) });
    const procedureId = await store.ensureProcedure(TRODJR_PROJECT, '10002', 'acc-01', 1);
    await store.insertRun({ id: 'run-1', procedureId, startedBy: 'acc-01', at: 1 });
    const result = resultFor(refundLog(), { id: 'run-1', procedureId });
    if (result.kind !== 'draft') throw new Error(result.kind);
    const teams = { ...result, draft: { ...result.draft, steps: result.draft.steps.map((s) => ({ ...s, team: s.activityId === `status:${FINANCE}` ? '10630' : '10628' })) } };
    await store.writeResult('run-1', JSON.stringify(teams), 2);
    for (const [from, to] of [['queued', 'collecting'], ['collecting', 'mining'], ['mining', 'labelling'], ['labelling', 'drafted']] as const) await store.transition('run-1', from, to, 3);
    await store.finishStep('run-1', 'label', { at: 4, outcome: 'fallback' });
    const res = await getDraft({ payload: { runId: 'run-1' } }, ctx, d);
    if (!('result' in res) || res.result?.kind !== 'draft') throw new Error('expected a draft');
    return { steps: res.result.steps, calls: user.calls.map((c) => c.path) };
  }

  it('names each team from the work type\'s create metadata', async () => {
    const { steps, calls } = await draftWithTeams(meta);
    expect(steps.map((s) => s.team)).toEqual(['Support', 'Support', 'Support', 'Finance approvals']);
    expect(calls.filter((p) => p === CREATEMETA)).toHaveLength(1);
  });

  it('a failed lookup leaves the option ID, never a guess', async () => {
    const { steps } = await draftWithTeams({ status: 403, body: { errorMessages: ['No permission'] } });
    expect(steps.map((s) => s.team)).toEqual(['10628', '10628', '10628', '10630']);
  });
});

describe('labelInfo (contract with M2-06)', () => {
  it('maps the label step outcome to a source and a fallback reason', () => {
    expect(labelInfo(null)).toBeNull();
    expect(labelInfo('llm')).toEqual({ source: 'llm', fallback: null });
    expect(labelInfo('deterministic')).toEqual({ source: 'deterministic', fallback: null });
    expect(labelInfo('fallback:cap')).toEqual({ source: 'deterministic', fallback: 'cap' });
    expect(labelInfo('fallback:paused')).toEqual({ source: 'deterministic', fallback: 'paused' });
    expect(labelInfo('fallback:moderation')).toEqual({ source: 'deterministic', fallback: 'unavailable' });
    expect(labelInfo('INTERNAL')).toBeNull();
    // The harness reasons M2-06 records.
    expect(labelInfo('fallback:kill_switch')).toEqual({ source: 'deterministic', fallback: 'paused' });
    expect(labelInfo('fallback:cap_reached')).toEqual({ source: 'deterministic', fallback: 'cap' });
    for (const r of ['max_calls', 'timeout', 'moderated', 'invalid_output', 'llm_error']) expect(labelInfo(`fallback:${r}`)).toEqual({ source: 'deterministic', fallback: 'unavailable' });
  });

  it('storedLabels reads run_label JSON and ignores junk', () => {
    expect([...storedLabels(JSON.stringify({ labels: { a: 'A', b: 3 } }))]).toEqual([['a', 'A']]);
    expect(storedLabels('not json').size).toBe(0);
    expect(storedLabels(null).size).toBe(0);
  });
});
