import { describe, expect, it, vi } from 'vitest';
import type { JiraRequest, JiraTransport } from '../../adapters/jira/http';
import type { HarnessDeps } from '../../adapters/llm/harness';
import { memoryRunStore } from '../../adapters/sql/runs.fake';
import { sqliteDb } from '../../adapters/sql/sqlite.testkit';
import type { AccountId, FieldId, IssueTypeId, ProcedureId, ProjectId } from '../../domain/ids';
import { groundTruthEventLog, type SampleIds } from '../../domain/sample/event-log';
import { REFUND_SOP } from '../../domain/sample/refund-sop';
import { refundGroundTruth } from '../../domain/sample/refund-ground-truth';
import { mapRevision, sopEventOf, type SopMapDeps } from '../consumers/sop-map';
import { resultFor } from '../consumers/discovery-collect';
import { GUARD, NOT_FOUND } from '../guard';
import { RESOLVERS } from './index';
import { clear, decide, get, save, status, type SopDeps, type SopView } from './sop';

vi.mock('@forge/api', () => ({ default: {}, assumeTrustedRoute: (p: string) => p }));
vi.mock('@forge/events', () => ({ Queue: class {} }));
vi.mock('@forge/kvs', () => ({ kvs: {}, Filter: class {}, FilterConditions: {} }));
vi.mock('@forge/sql', () => ({ sql: {}, migrationRunner: {} }));
vi.mock('@forge/llm', () => ({ chat: vi.fn() }));

const OWNER = 'acc-02' as AccountId;
const ADMIN = 'acc-01' as AccountId;
const OTHER = 'acc-09' as AccountId;
const PROJECT = '10300';
const TYPE = '10206';
const STATUS = { received: '10401', check: '10402', financeApproval: '10403', legalCheck: '10404', issueRefund: '10405', done: '10001' } as const;
const IDS: SampleIds = {
  projectId: PROJECT as ProjectId,
  issueTypeId: TYPE as IssueTypeId,
  statusIds: STATUS as unknown as SampleIds['statusIds'],
  amountFieldId: 'customfield_10900' as FieldId,
  accountTypeFieldId: 'customfield_10901' as FieldId,
  teamFieldId: 'customfield_10902' as FieldId,
  firstIssueId: 70000,
  t0: Date.UTC(2026, 11, 1),
};
const NAMES: Record<string, string> = { '10401': 'Received', '10402': 'Check order and amount', '10403': 'Finance approval', '10404': 'Legal check', '10405': 'Issue refund', '10001': 'Done', '10499': 'Manager sign-off' };

/**
 * Jira for the sample work type, in the recorded response shapes (`M1-03-project-statuses.json`,
 * `P8-fields.json`): its workflow statuses (one, "Manager sign-off", is never used) and the rule fields.
 */
const jira: JiraTransport = (req: JiraRequest) => {
  const ok = (body: unknown) => Promise.resolve({ status: 200, headers: { get: () => null }, json: () => Promise.resolve(body) });
  if (req.path === `/rest/api/3/project/${PROJECT}/statuses`) return ok([{ id: TYPE, name: 'Refund', statuses: Object.entries(NAMES).map(([id, name]) => ({ id, name })) }, { id: '10002', name: 'Task', statuses: [{ id: '3', name: 'In Progress' }] }]);
  if (req.path === '/rest/api/3/field') return ok([{ id: 'customfield_10900', name: 'Amount' }, { id: 'customfield_10901', name: 'Account type' }]);
  return Promise.reject(new Error(`no route ${req.path}`));
};

/** A drafted run of the ground truth (the real collector's `resultFor`, with per-case facts). */
async function setup() {
  const sql = sqliteDb();
  const client = { driver: sql.driver };
  const store = memoryRunStore();
  const procedureId = (await store.ensureProcedure(PROJECT, TYPE, ADMIN, 1)) as ProcedureId;
  sql.db.exec(`INSERT INTO work_procedure (id, project_id, issue_type_id, owner_account_id, created_by, created_at) VALUES ('${procedureId}', '${PROJECT}', '${TYPE}', '${OWNER}', '${ADMIN}', 1)`);
  await store.insertRun({ id: 'run-s', procedureId, startedBy: ADMIN, at: 1 });
  await store.writeResult('run-s', JSON.stringify(resultFor(groundTruthEventLog(refundGroundTruth(), IDS), { id: 'run-s', procedureId })), 2);
  for (const [from, to] of [['queued', 'collecting'], ['collecting', 'mining'], ['mining', 'labelling'], ['labelling', 'drafted']] as const) await store.transition('run-s', from, to, 3);
  const pushed: { procedureId: string; rev: number }[] = [];
  let t = 1_000;
  let viewer: string = ADMIN;
  let id = 0;
  const deps: SopDeps = {
    client,
    store,
    perms: () => ({ canBrowse: (ids) => Promise.resolve(new Set(ids)), isProjectAdmin: () => Promise.resolve(viewer === ADMIN), isSiteAdmin: () => Promise.resolve(false) }),
    userJira: jira,
    enqueue: (e) => Promise.resolve(void pushed.push({ ...e })),
    audit: { driver: sql.driver },
    now: () => (t += 1_000),
    newId: () => `id-${++id}`,
  };
  const as = (who: AccountId) => {
    viewer = who;
    return { accountId: who, projectId: PROJECT as ProjectId };
  };
  return { sql, client, store, procedureId, deps, pushed, as };
}

/** Consumer deps whose model answers with `args` (a hand-built tool call in the recorded shape), or is switched off. */
function mapDeps(base: Awaited<ReturnType<typeof setup>>, args: unknown, opts: { kill?: boolean; cap?: boolean } = {}): SopMapDeps & { chats: number } {
  const out = { chats: 0 } as SopMapDeps & { chats: number };
  const harness: HarnessDeps = {
    chat: () => {
      out.chats++;
      return Promise.resolve({ choices: [{ finish_reason: 'tool_use', index: 0, message: { role: 'assistant', content: [], tool_calls: [{ id: 't', type: 'function', function: { name: 'map_sentences', arguments: JSON.stringify(args) } }] } }], usage: { input_tokens: 1_200, output_tokens: 400 } } as never);
    },
    killSwitch: () => Promise.resolve(opts.kill === true),
    dailyCap: () => Promise.resolve(opts.cap === true ? 0 : 400_000),
    tokensToday: () => Promise.resolve({ day: 'd', tokensIn: 0, tokensOut: 0, calls: 0 }),
    addTokens: () => Promise.resolve(),
    callsUsed: () => Promise.resolve(0),
    recordUsage: () => Promise.resolve(),
    log: () => undefined,
  };
  return Object.assign(out, { client: base.client, store: base.store, jira, harness, callsUsed: () => Promise.resolve(1), now: () => 5_000, log: () => undefined });
}

const req = (payload: Record<string, unknown>) => ({ payload, context: {} });
/** The correct mappings for the sample SOP (what the live recording is checked against). */
const SAMPLE_ARGS = {
  mappings: [
    { sentence: 0, mapping: { kind: 'step', stepKey: 'status:10401' } },
    { sentence: 1, mapping: { kind: 'step', stepKey: 'status:10403' } },
    { sentence: 2, mapping: { kind: 'activity', activityId: 'status:10403', when: { fieldId: 'customfield_10900', op: 'lt', value: 100 } } },
    { sentence: 3, mapping: { kind: 'step', stepKey: 'status:10405' } },
    { sentence: 4, mapping: { kind: 'step', stepKey: 'status:10001' } },
  ],
};

describe('sop.save → sop-map → sop.get on the sample', () => {
  it('saves the sample SOP (5 sentences), queues only { procedureId, rev }, maps once, and a duplicate delivery is a no-op', async () => {
    const base = await setup();
    const { deps, pushed, procedureId, as, sql } = base;
    expect(await save(req({ procedureId, text: REFUND_SOP }), as(OWNER), deps)).toEqual({ ok: true, state: 'mapping', rev: 1, sentences: 5, source: null, reason: null });
    expect(pushed).toEqual([{ procedureId, rev: 1 }]);
    const e = sopEventOf({ body: pushed[0] });
    expect(e).toEqual({ procedureId, rev: 1 });
    const m = mapDeps(base, SAMPLE_ARGS);
    expect(await mapRevision(procedureId, 1, m)).toBe('mapped');
    expect(await mapRevision(procedureId, 1, m)).toBe('noop');
    expect(m.chats).toBe(1);
    expect(sql.all('SELECT COUNT(*) AS c FROM sop_mapping')).toEqual([{ c: 5 }]);
    expect(await status(req({ procedureId }), as(OTHER), deps)).toEqual({ ok: true, state: 'mapped', rev: 1, sentences: 5, source: 'llm', reason: null });
  });

  it('confirming every proposal one at a time gives 2 practised-not-written, 1 written-never-practised (0 of 31), 4 agrees', async () => {
    const base = await setup();
    const { deps, procedureId, as } = base;
    await save(req({ procedureId, text: REFUND_SOP }), as(OWNER), deps);
    await mapRevision(procedureId, 1, mapDeps(base, SAMPLE_ARGS));
    let view = (await get(req({ procedureId }), as(OWNER), deps)) as SopView;
    expect(view.gaps?.pending).toEqual([0, 1, 2, 3, 4]);
    for (let i = 0; i < 5; i++) view = (await decide(req({ procedureId, rev: 1, sentence: i, action: 'confirm' }), as(OWNER), deps)) as SopView;
    expect(view.gaps?.practisedNotWritten.map((s) => s.activityId)).toEqual(['status:10402', 'status:10404']);
    expect(view.gaps?.writtenNeverPractised).toEqual([{ idx: 2, n: 31 }]);
    expect(view.gaps?.agrees.map((a) => a.idx)).toEqual([0, 1, 3, 4]);
    expect(view.sentences[2]?.count).toEqual({ k: 0, n: 31 });
    expect(view.allowed.activities.map((a) => a.name)).toContain('Manager sign-off');
  });

  it('an LLM proposal referencing an unknown key is stored as none, never as a mapping', async () => {
    const base = await setup();
    const { deps, procedureId, as, sql } = base;
    await save(req({ procedureId, text: 'Approve everything.\nLog the request.' }), as(OWNER), deps);
    await mapRevision(procedureId, 1, mapDeps(base, { mappings: [{ sentence: 0, mapping: { kind: 'step', stepKey: 'approve' } }, { sentence: 1, mapping: { kind: 'step', stepKey: 'status:10401' } }] }));
    expect(sql.all('SELECT sentence_idx, mapping_json FROM sop_mapping ORDER BY sentence_idx')).toEqual([
      { sentence_idx: 0, mapping_json: '{"kind":"none"}' },
      { sentence_idx: 1, mapping_json: '{"kind":"step","stepKey":"status:10401"}' },
    ]);
  });

  it('numbers in the model output change nothing: counts come only from count.ts', async () => {
    const base = await setup();
    const { deps, procedureId, as } = base;
    await save(req({ procedureId, text: REFUND_SOP }), as(OWNER), deps);
    const lying = { mappings: SAMPLE_ARGS.mappings.map((m) => ({ ...m, count: '12 of 31', k: 12, n: 31 })) };
    await mapRevision(procedureId, 1, mapDeps(base, lying));
    const view = (await get(req({ procedureId }), as(OWNER), deps)) as SopView;
    expect(view.sentences.map((s) => s.count)).toEqual([{ k: 50, n: 50 }, { k: 9, n: 50 }, { k: 0, n: 31 }, { k: 50, n: 50 }, { k: 50, n: 50 }]);
  });
});

describe('fallback and manual mapping (AC 5)', () => {
  for (const [label, opts] of [['the kill switch on', { kill: true }], ['the daily cap hit', { cap: true }]] as const) {
    it(`${label} → every sentence is none; a manual mapping via sop.decide gives correct counts`, async () => {
      const base = await setup();
      const { deps, procedureId, as } = base;
      await save(req({ procedureId, text: REFUND_SOP }), as(OWNER), deps);
      const m = mapDeps(base, SAMPLE_ARGS, opts);
      expect(await mapRevision(procedureId, 1, m)).toBe('fallback');
      expect(m.chats).toBe(0);
      let view = (await get(req({ procedureId }), as(OWNER), deps)) as SopView;
      expect(view.sentences.every((s) => s.proposal?.kind === 'none' && s.proposalSource === 'fallback')).toBe(true);
      expect(view.gaps?.couldntMatch).toEqual([0, 1, 2, 3, 4]);
      view = (await decide(req({ procedureId, rev: 1, sentence: 2, action: 'manual', mapping: { kind: 'activity', activityId: 'status:10403', when: { fieldId: 'customfield_10900', op: 'lt', value: 100 } } }), as(ADMIN), deps)) as SopView;
      expect(view.sentences[2]).toMatchObject({ decision: 'manual', count: { k: 0, n: 31 } });
      expect(view.gaps?.writtenNeverPractised).toEqual([{ idx: 2, n: 31 }]);
      view = (await decide(req({ procedureId, rev: 1, sentence: 1, action: 'manual', mapping: { kind: 'activity', activityId: 'status:10403', when: { fieldId: 'customfield_10900', op: 'gt', value: 500 } } }), as(ADMIN), deps)) as SopView;
      expect(view.sentences[1]?.count).toEqual({ k: 9, n: 9 });
      expect(await decide(req({ procedureId, rev: 1, sentence: 0, action: 'manual', mapping: { kind: 'step', stepKey: 'status:99' } }), as(ADMIN), deps)).toEqual({ ok: false, error: 'bad_request', reason: 'unknown_mapping' });
    });
  }
});

describe('authorization (ADR-0011)', () => {
  it('a non-owner non-admin is refused with not_found on save, decide and clear; reads are allowed', async () => {
    const base = await setup();
    const { deps, procedureId, as, sql } = base;
    await save(req({ procedureId, text: REFUND_SOP }), as(OWNER), deps);
    await mapRevision(procedureId, 1, mapDeps(base, SAMPLE_ARGS));
    expect(await decide(req({ procedureId, rev: 1, sentence: 0, action: 'confirm' }), as(OTHER), deps)).toBe(NOT_FOUND);
    expect(await save(req({ procedureId, text: 'Do it.' }), as(OTHER), deps)).toBe(NOT_FOUND);
    expect(await clear(req({ procedureId }), as(OTHER), deps)).toBe(NOT_FOUND);
    expect(sql.all('SELECT id FROM sop_decision')).toEqual([]);
    expect((await get(req({ procedureId }), as(OTHER), deps)) as SopView).toMatchObject({ ok: true, canDecide: false });
  });

  it('payload IDs are ignored in favour of req.context: a spoofed projectId or another project is not found', async () => {
    const base = await setup();
    const { deps, procedureId, as } = base;
    await save(req({ procedureId, text: REFUND_SOP }), as(OWNER), deps);
    expect(await decide(req({ procedureId, projectId: '10999', rev: 1, sentence: 0, action: 'reject' }), { accountId: OWNER, projectId: '10999' as ProjectId }, deps)).toBe(NOT_FOUND);
    const spoof = await decide(req({ procedureId, projectId: '10999', issueTypeId: '1', accountId: ADMIN, rev: 1, sentence: 0, action: 'reject' }), as(OWNER), deps);
    expect(spoof).toMatchObject({ ok: true });
    expect(base.sql.all('SELECT decided_by, role FROM sop_decision')).toEqual([{ decided_by: OWNER, role: 'owner' }]);
    expect(base.sql.all("SELECT kind FROM audit WHERE kind = 'sop_decision'")).toEqual([{ kind: 'sop_decision' }]);
  });

  it('every sop.* resolver is guarded by browse; there is no bulk-decide resolver', () => {
    for (const k of ['sop.save', 'sop.status', 'sop.get', 'sop.decide', 'sop.clear']) expect(RESOLVERS[k]?.[GUARD]).toBe('browse');
    expect(Object.keys(RESOLVERS).filter((k) => k.startsWith('sop.')).sort()).toEqual(['sop.clear', 'sop.decide', 'sop.get', 'sop.save', 'sop.status']);
  });
});

describe('revisions', () => {
  it('a new save replaces the old revision (earlier rows deleted); a decision on a stale rev is refused; clear removes all', async () => {
    const base = await setup();
    const { deps, procedureId, as, sql } = base;
    await save(req({ procedureId, text: REFUND_SOP }), as(OWNER), deps);
    await mapRevision(procedureId, 1, mapDeps(base, SAMPLE_ARGS));
    await decide(req({ procedureId, rev: 1, sentence: 0, action: 'confirm' }), as(OWNER), deps);
    expect(await save(req({ procedureId, text: 'Log the request.' }), as(OWNER), deps)).toMatchObject({ rev: 2, sentences: 1 });
    expect(sql.all('SELECT rev FROM sop')).toEqual([{ rev: 2 }]);
    expect(sql.all('SELECT COUNT(*) AS c FROM sop_mapping WHERE rev = 1')).toEqual([{ c: 0 }]);
    expect(sql.all('SELECT COUNT(*) AS c FROM sop_decision')).toEqual([{ c: 0 }]);
    expect(await mapRevision(procedureId, 1, mapDeps(base, SAMPLE_ARGS))).toBe('stale');
    expect(await decide(req({ procedureId, rev: 1, sentence: 0, action: 'confirm' }), as(OWNER), deps)).toEqual({ ok: false, error: 'bad_request', reason: 'stale_rev' });
    expect(await save(req({ procedureId, text: 'x'.repeat(20_001) }), as(OWNER), deps)).toEqual({ ok: false, error: 'bad_request', reason: 'too_long' });
    expect(await clear(req({ procedureId }), as(ADMIN), deps)).toEqual({ ok: true });
    expect(sql.all('SELECT COUNT(*) AS c FROM sop')).toEqual([{ c: 0 }]);
    expect(await status(req({ procedureId }), as(OWNER), deps)).toEqual({ ok: true, state: 'none' });
  });
});
