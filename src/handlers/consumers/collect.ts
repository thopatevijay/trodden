import { changeRecords, fetchStatusHistories } from '../../adapters/jira/changelog';
import { forgeTransport, JiraError, type JiraTransport } from '../../adapters/jira/http';
import { searchResolved } from '../../adapters/jira/search';
import { ensureMigrated } from '../../adapters/sql/migrate';
import { sqlRunStore, type RunStore, type TransitionExtra } from '../../adapters/sql/runs';
import { buildCase } from '../../domain/history';
import { parseIssueId, parseIssueTypeId, parseProjectId, type ProcedureId, type RunId } from '../../domain/ids';
import { validateDraft } from '../../domain/invariants';
import { naiveDraft } from '../../domain/mining/naiveDfg';
import { nextRunState, type RunEvent, type RunState } from '../../domain/run';

/**
 * The `discovery-collect` consumer (ADR-0005): the event carries only `{ runId }`. It collects as
 * the app (a queue has no user), mines the naive graph, writes `run_result` once and releases the
 * run's lock. Raw events stay in memory (ADR-0003). Idempotent: a redelivered event for a run that is
 * already `drafted` or `failed` writes nothing.
 */

/** The only queue payload Trodden sends (ADR-0005). */
export type CollectPayload = { runId: string };

export const QUEUE_KEY = 'discovery-collect';
export const RESULT_VERSION = 1;

export interface CollectDeps {
  readonly store: RunStore;
  readonly jira: JiraTransport;
  readonly now?: () => number;
  readonly log?: (line: string) => void;
}

export type CollectOutcome = 'drafted' | 'failed' | 'noop';

/** The run-result JSON (`run_result.result_json`). */
export interface RunResult {
  readonly version: typeof RESULT_VERSION;
  readonly miner: 'naive';
  readonly draft: ReturnType<typeof naiveDraft>;
}

class RunFailed extends Error {
  constructor(readonly code: string) {
    super(code);
  }
}

function failureCode(err: unknown): string {
  if (err instanceof RunFailed) return err.code;
  if (err instanceof JiraError) return err.code === 'rate_limited' ? 'rate_limited' : 'jira_error';
  return 'internal';
}

async function collectCases(run: { projectId: string; issueTypeId: string }, jira: JiraTransport) {
  const projectId = parseProjectId(run.projectId);
  const issueTypeId = parseIssueTypeId(run.issueTypeId);
  if (projectId === null || issueTypeId === null) throw new RunFailed('bad_run');
  const issues = await searchResolved(jira, projectId, issueTypeId);
  const histories = await fetchStatusHistories(jira, issues.map((i) => i.issueId));
  return issues.flatMap((issue) => {
    const issueId = parseIssueId(issue.issueId);
    if (issueId === null) return [];
    return [buildCase({ issueId, projectId, issueTypeId, resolvedAt: issue.resolvedAt, attributes: {}, changes: changeRecords(issue, histories.get(issue.issueId) ?? []), teamFieldId: null })];
  });
}

export async function collectRun(runId: string, deps: CollectDeps): Promise<CollectOutcome> {
  const { store, jira, now = Date.now, log = console.log } = deps;
  const run = await store.getRun(runId);
  if (run === null || run.state === 'drafted' || run.state === 'failed') return 'noop';
  let state: RunState = run.state;
  const advance = async (event: RunEvent, extra?: TransitionExtra): Promise<void> => {
    const next = nextRunState(state, event);
    if (!next.ok) return;
    if (await store.transition(runId, state, next.state, now(), extra)) state = next.state;
    else throw new RunFailed('lost_race');
  };
  const started = now();
  try {
    if (state === 'queued') await advance('start');
    const cases = await collectCases(run, jira);
    if (cases.length === 0) throw new RunFailed('no_resolved_items');
    if (state === 'collecting') await advance('collected', { casesN: cases.length, collectMs: now() - started });
    const mineStarted = now();
    const draft = naiveDraft(cases, { runId: runId as RunId, procedureId: run.procedureId as ProcedureId });
    if (validateDraft(draft).length > 0) throw new RunFailed('invalid_draft');
    if (state === 'mining') await advance('mined', { mineMs: now() - mineStarted });
    const result: RunResult = { version: RESULT_VERSION, miner: 'naive', draft };
    await store.writeResult(runId, JSON.stringify(result), now());
    if (state === 'labelling') await advance('labelled');
    log(JSON.stringify({ event: 'collect', runId, outcome: 'drafted', cases: cases.length, steps: draft.steps.length, ms: now() - started }));
    return 'drafted';
  } catch (err: unknown) {
    const code = failureCode(err);
    if (code === 'lost_race') return 'noop';
    await advance('fail', { errorCode: code, errorDetail: err instanceof Error ? err.message.slice(0, 500) : code });
    log(JSON.stringify({ event: 'collect', runId, outcome: 'failed', code, ms: now() - started }));
    return 'failed';
  } finally {
    await store.releaseActive(run.procedureId, runId);
  }
}

/** Forge consumer entry point: `consumer: [{ key, queue: discovery-collect, function: collect }]`. */
export async function handler(event: { body?: unknown }): Promise<void> {
  const body = event.body;
  const runId = typeof body === 'object' && body !== null && 'runId' in body && typeof body.runId === 'string' ? body.runId : null;
  if (runId === null) return;
  const migrated = await ensureMigrated({ waitMs: 20_000 });
  if (migrated.state !== 'ready') throw new Error(`migrations not ready: ${migrated.state}`);
  await collectRun(runId, { store: sqlRunStore(), jira: forgeTransport('app') });
}
