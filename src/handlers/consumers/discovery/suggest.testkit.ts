/**
 * Test-only (M3-08): a drafted run of M2-04's ground truth, Jira in the recorded response shapes
 * (`P4-comments-endpoint.json` comment bodies in ADF, `M1-03-project-statuses.json`, the bulkfetch of
 * `M2-07-issue-bulkfetch-as-user.json`), and a harness that answers with a given forced tool call.
 * Never used in the product path.
 */
import type { JiraRequest, JiraResponse, JiraTransport } from '../../../adapters/jira/http';
import type { KeyValueStore } from '../../../adapters/kvs/store';
import type { HarnessDeps } from '../../../adapters/llm/harness';
import { memoryRunStore } from '../../../adapters/sql/runs.fake';
import { sqliteDb } from '../../../adapters/sql/sqlite.testkit';
import { readRunSuggestions, writeRunSuggestions } from '../../../adapters/sql/suggestions';
import type { AccountId, FieldId, IssueTypeId, ProcedureId, ProjectId } from '../../../domain/ids';
import { groundTruthEventLog, type SampleIds } from '../../../domain/sample/event-log';
import { refundGroundTruth } from '../../../domain/sample/refund-ground-truth';
import type { FetchedComment } from '../../../domain/suggestions';
import { resultFor } from '../discovery-collect';
import type { SuggestDeps } from './suggest';

export const OWNER = 'acc-02' as AccountId;
export const ADMIN = 'acc-01' as AccountId;
export const OTHER = 'acc-09' as AccountId;
export const PROJECT = '10300';
export const TYPE = '10206';
export const RUN = 'run-s';
const STATUS = { received: '10401', check: '10402', financeApproval: '10403', legalCheck: '10404', issueRefund: '10405', done: '10001' } as const;
export const IDS: SampleIds = {
  projectId: PROJECT as ProjectId,
  issueTypeId: TYPE as IssueTypeId,
  statusIds: STATUS as unknown as SampleIds['statusIds'],
  amountFieldId: 'customfield_10900' as FieldId,
  accountTypeFieldId: 'customfield_10901' as FieldId,
  teamFieldId: 'customfield_10902' as FieldId,
  firstIssueId: 70000,
  t0: Date.UTC(2026, 11, 1),
};
export const NAMES: Record<string, string> = { '10401': 'Received', '10402': 'Check order and amount', '10403': 'Finance approval', '10404': 'Legal check', '10405': 'Issue refund', '10001': 'Done' };

/** A comment body as REST v3 returns it (P4 recording): one ADF paragraph. */
export const adf = (text: string) => ({ type: 'doc', version: 1, content: [{ type: 'paragraph', content: [{ type: 'text', text }] }] });
export const keyOf = (issueId: string): string => `TROD-${Number(issueId) - 69_999}`;

export interface JiraOptions {
  /** Issues the caller can't see: their comments and bulkfetch rows are absent (404). */
  readonly hidden?: ReadonlySet<string>;
  /** Answer every comment-list call with 429 and this Retry-After. */
  readonly rateLimitSec?: number;
}

const res = (status: number, body: unknown, headers: Record<string, string> = {}): Promise<JiraResponse> =>
  Promise.resolve({ status, headers: { get: (n: string) => headers[n.toLowerCase()] ?? null }, json: () => Promise.resolve(body) });

/** Jira with `comments`; records every path it is asked for. */
export function fakeJira(comments: readonly FetchedComment[], opts: JiraOptions = {}): JiraTransport & { paths: string[] } {
  const paths: string[] = [];
  const hidden = opts.hidden ?? new Set<string>();
  const t = (req: JiraRequest): Promise<JiraResponse> => {
    paths.push(req.path);
    if (req.path === `/rest/api/3/project/${PROJECT}/statuses`) return res(200, [{ id: TYPE, name: 'Refund', statuses: Object.entries(NAMES).map(([id, name]) => ({ id, name })) }]);
    const list = /^\/rest\/api\/3\/issue\/([0-9]+)\/comment\?/.exec(req.path);
    if (list !== null) {
      if (opts.rateLimitSec !== undefined) return res(429, {}, { 'retry-after': String(opts.rateLimitSec) });
      const id = list[1] as string;
      if (hidden.has(id)) return res(404, { errorMessages: ['Issue does not exist or you do not have permission to see it.'] });
      const mine = comments.filter((c) => c.issueId === id).map((c) => ({ id: c.commentId, body: adf(c.text), author: { accountId: 'acc-02', accountType: 'app' }, created: '2026-12-12T09:43:34.597-0500', jsdPublic: true }));
      return res(200, { startAt: 0, maxResults: 5, total: mine.length, comments: mine });
    }
    const one = /^\/rest\/api\/3\/issue\/([0-9]+)\/comment\/([0-9]+)$/.exec(req.path);
    if (one !== null) {
      const c = comments.find((x) => x.issueId === one[1] && x.commentId === one[2]);
      if (c === undefined || hidden.has(c.issueId)) return res(404, { errorMessages: ['Not found'] });
      return res(200, { id: c.commentId, body: adf(c.text), jsdPublic: true });
    }
    if (req.path === '/rest/api/3/issue/bulkfetch' && req.method === 'POST') {
      const ids = ((req.body as { issueIdsOrKeys?: string[] } | undefined)?.issueIdsOrKeys ?? []).filter((id) => !hidden.has(id));
      return res(200, { expand: 'schema,names', issues: ids.map((id) => ({ id, key: keyOf(id), fields: { summary: `Refund request ${keyOf(id)}` } })), issueErrors: [] });
    }
    return Promise.reject(new Error(`no route ${req.method} ${req.path}`));
  };
  return Object.assign(t, { paths });
}

/** A harness whose model answers with `response` (a raw chat() result) or forced-tool `args`. */
export function harnessAnswering(answer: { args: unknown } | { response: unknown }, opts: { kill?: boolean } = {}): HarnessDeps & { chats: number; prompts: unknown[] } {
  const out = { chats: 0, prompts: [] as unknown[] };
  const response =
    'response' in answer
      ? answer.response
      : { choices: [{ finish_reason: 'tool_use', message: { role: 'assistant', content: [], tool_calls: [{ id: 't', type: 'function', function: { name: 'suggest_from_comments', arguments: JSON.stringify(answer.args) } }] } }], usage: { input_tokens: 1_500, output_tokens: 300 } };
  let calls = 0;
  return Object.assign(out, {
    chat: (prompt: unknown) => {
      out.chats++;
      out.prompts.push(prompt);
      return Promise.resolve(response as never);
    },
    killSwitch: () => Promise.resolve(opts.kill === true),
    dailyCap: () => Promise.resolve(400_000),
    tokensToday: () => Promise.resolve({ day: 'd', tokensIn: 0, tokensOut: 0, calls: 0 }),
    addTokens: () => Promise.resolve(),
    callsUsed: () => Promise.resolve(calls),
    recordUsage: () => Promise.resolve(void (calls += 1)),
    log: () => undefined,
  });
}

/** An in-memory KVS. */
export function memoryKvs(): KeyValueStore & { data: Map<string, unknown> } {
  const data = new Map<string, unknown>();
  return { data, get: <T>(k: string) => Promise.resolve(data.get(k) as T | undefined), set: <T>(k: string, v: T) => Promise.resolve(void data.set(k, v)) };
}

/** A drafted run of the ground truth (50 cases, IDs 70000-70049) whose procedure is owned by OWNER. */
export async function drafted() {
  const sql = sqliteDb();
  const client = { driver: sql.driver };
  const store = memoryRunStore();
  const procedureId = (await store.ensureProcedure(PROJECT, TYPE, ADMIN, 1)) as ProcedureId;
  sql.db.exec(`INSERT INTO work_procedure (id, project_id, issue_type_id, owner_account_id, created_by, created_at) VALUES ('${procedureId}', '${PROJECT}', '${TYPE}', '${OWNER}', '${ADMIN}', 1)`);
  await store.insertRun({ id: RUN, procedureId, startedBy: ADMIN, at: 1 });
  await store.writeResult(RUN, JSON.stringify(resultFor(groundTruthEventLog(refundGroundTruth(), IDS), { id: RUN, procedureId })), 2);
  for (const [from, to] of [['queued', 'collecting'], ['collecting', 'mining'], ['mining', 'labelling'], ['labelling', 'drafted']] as const) await store.transition(RUN, from, to, 3, to === 'drafted' ? { step: 'labelled' } : {});
  return { sql, client, store, procedureId, kvs: memoryKvs() };
}

/** Consumer deps over `drafted()`, with a spy on the comment fetch. */
export function suggestDeps(base: Awaited<ReturnType<typeof drafted>>, jira: JiraTransport, harness: HarnessDeps, on: boolean): SuggestDeps & { fetches: string[][]; pushed: { runId: string; delay?: number }[] } {
  const fetches: string[][] = [];
  const pushed: { runId: string; delay?: number }[] = [];
  let t = 10_000;
  return {
    fetches,
    pushed,
    store: base.store,
    jira,
    harness,
    enabled: () => Promise.resolve(on),
    fetchComments: async (j, ids) => {
      fetches.push([...ids]);
      const { fetchCaseComments } = await import('../../../adapters/jira/comments');
      return fetchCaseComments(j, ids);
    },
    callsUsed: () => harness.callsUsed(RUN),
    readSuggestions: (runId) => readRunSuggestions(runId, base.client),
    writeSuggestions: (runId, r, at) => writeRunSuggestions(runId, r, at, base.client),
    enqueue: (e, delay) => Promise.resolve(void pushed.push({ runId: e.runId, ...(delay === undefined ? {} : { delay }) })),
    now: () => (t += 10),
    random: () => 0,
    log: () => undefined,
  };
}
