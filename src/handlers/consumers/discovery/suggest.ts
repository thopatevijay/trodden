import { Queue } from '@forge/events';
import { fetchCaseComments } from '../../../adapters/jira/comments';
import { jiraClient, RateLimited } from '../../../adapters/jira/client';
import { forgeTransport, type JiraTransport } from '../../../adapters/jira/http';
import { emitVia, metered } from '../../../adapters/jira/points';
import { statusNames } from '../../../adapters/jira/issueTypes';
import { getSuggestFromComments } from '../../../adapters/kvs/store';
import { forgeHarnessDeps, type HarnessDeps } from '../../../adapters/llm/harness';
import { SUGGEST_MAX_CALLS, suggestFromComments } from '../../../adapters/llm/comment-suggestions';
import { ensureMigrated } from '../../../adapters/sql/migrate';
import { runLlmCalls, sqlRunStore, type RunStore } from '../../../adapters/sql/runs';
import { readRunSuggestions, writeRunSuggestions, type RunSuggestions } from '../../../adapters/sql/suggestions';
import { parseProcedureId, parseProjectId, parseStatusId, type ProcedureId, type StatusId } from '../../../domain/ids';
import { sampleCases, type FetchedComment } from '../../../domain/suggestions';
import { jsonLog, MAX_DELAY_SEC, MAX_RATE_LIMIT_REQUEUES, runIdOf, type DiscoveryEvent, type RunResultV2 } from '../pipeline';

/**
 * The optional `suggest` step (M3-08, ADR-0005, ADR-0008, ADR-0012, ADR-0020, ADR-0026). It runs after
 * `label` has drafted the run, only while the procedure's "Suggest from comments" setting is on, and
 * its event carries only `{ runId }`. In memory, inside this consumer, it samples ≤ 50 of the run's
 * cases by issue ID, fetches their comments as the app (timeout; a 429 requeues), and calls the LLM
 * through the M2-06 harness with the comments inside the data envelope.
 *
 * Checkpoint: the write-once `run_suggestion` row (PK `run_id`) plus `run_step` `suggest`. A run with a
 * row is acked untouched. The step never fails or changes the run: `run_result`, the steps, their
 * order and their counts are never written here. Whatever happens, the row holds IDs and offsets only.
 */
export const SUGGEST_QUEUE = 'discovery-suggest';
export type SuggestOutcome = 'suggested' | 'fallback' | 'off' | 'requeued' | 'noop';

export interface SuggestDeps {
  readonly store: RunStore;
  /** Raw Jira transport, as the app; wrapped with the counting client here. */
  readonly jira: JiraTransport;
  readonly harness: HarnessDeps;
  /** The procedure's "Suggest from comments" setting (KVS). */
  readonly enabled: (procedureId: ProcedureId) => Promise<boolean>;
  readonly fetchComments: (jira: JiraTransport, issueIds: readonly string[]) => Promise<FetchedComment[]>;
  readonly callsUsed: (runId: string) => Promise<number>;
  readonly readSuggestions: (runId: string) => Promise<RunSuggestions | null>;
  readonly writeSuggestions: (runId: string, r: Omit<RunSuggestions, 'at'>, at: number) => Promise<boolean>;
  readonly enqueue: (event: DiscoveryEvent, delayInSeconds?: number) => Promise<void>;
  readonly now?: () => number;
  readonly random?: () => number;
  readonly log?: (line: Record<string, unknown>) => void;
}

export function forgeSuggestDeps(): SuggestDeps {
  const queue = new Queue({ key: SUGGEST_QUEUE });
  return {
    store: sqlRunStore(),
    jira: forgeTransport('app'),
    harness: forgeHarnessDeps(),
    enabled: (id) => getSuggestFromComments(id),
    fetchComments: (jira, ids) => fetchCaseComments(jira, ids),
    callsUsed: (runId) => runLlmCalls(runId),
    readSuggestions: (runId) => readRunSuggestions(runId),
    writeSuggestions: (runId, r, at) => writeRunSuggestions(runId, r, at),
    enqueue: async (e, delayInSeconds) => void (await queue.push({ body: { runId: e.runId }, ...(delayInSeconds === undefined ? {} : { delayInSeconds }) })),
  };
}

type DraftResult = Extract<RunResultV2, { kind: 'draft' }>;

/** Every case of the run: the union of the steps' evidence keys (each case contains at least one step). */
export const runCases = (r: DraftResult): string[] => [...new Set(r.draft.steps.flatMap((s) => s.evidenceKeys as readonly string[]))];

async function stepsFor(r: DraftResult, projectId: string, jira: JiraTransport): Promise<{ key: string; name: string }[]> {
  const pid = parseProjectId(projectId);
  const names = pid === null ? new Map<StatusId, string>() : await statusNames(jira, pid).catch(() => new Map<StatusId, string>());
  return r.draft.steps.map((s) => {
    const id = parseStatusId(s.activityId.replace(/^status:/, ''));
    return { key: s.key, name: (id === null ? undefined : names.get(id)) ?? s.activityId };
  });
}

export async function suggestRun(runId: string, deps: SuggestDeps): Promise<SuggestOutcome> {
  const { store, now = Date.now, random = Math.random, log = jsonLog } = deps;
  const run = await store.getRun(runId);
  const procedureId = parseProcedureId(run?.procedureId);
  if (run === null || procedureId === null || run.state !== 'drafted') return 'noop';
  if ((await deps.readSuggestions(runId)) !== null) return 'noop';
  // Off: nothing is fetched and nothing is written.
  if (!(await deps.enabled(procedureId))) {
    log({ event: 'suggest', runId, outcome: 'off' });
    return 'off';
  }
  const json = await store.getResult(runId);
  const result = json === null ? null : (JSON.parse(json) as RunResultV2);
  if (result?.kind !== 'draft') return 'noop';
  const started = now();
  const attempt = await store.startStep(runId, 'suggest', started);
  // M3-11: comment fetches are metered under the discovery runId (suggestions on vs off).
  const jira = jiraClient(metered(deps.jira, { flow: 'discovery', runId, emit: emitVia(log), now }), { random });
  const sampled = sampleCases(runCases(result));
  const finish = async (outcome: string, r: Omit<RunSuggestions, 'at'> | null): Promise<void> => {
    if (r !== null) await deps.writeSuggestions(runId, r, now());
    await store.finishStep(runId, 'suggest', { at: now(), outcome, jiraCalls: jira.calls(), casesN: sampled.length });
  };
  let comments: FetchedComment[];
  try {
    comments = await deps.fetchComments(jira, sampled);
  } catch (err: unknown) {
    if (err instanceof RateLimited && attempt <= MAX_RATE_LIMIT_REQUEUES) {
      const delay = Math.min(MAX_DELAY_SEC, err.retryAfterSec + 1 + Math.floor(random() * 10));
      await finish('rate_limited', null);
      await deps.enqueue({ runId }, delay);
      log({ event: 'suggest', runId, outcome: 'rate_limited', attempt, delaySec: delay, jiraCalls: jira.calls() });
      return 'requeued';
    }
    const reason = err instanceof RateLimited ? 'jira_rate_limited' : 'jira_error';
    await finish(`fallback:${reason}`, { suggestions: [], outcome: `fallback:${reason}`, sampled: sampled.length });
    log({ event: 'suggest', runId, outcome: 'fallback', code: reason, jiraCalls: jira.calls(), ms: now() - started });
    return 'fallback';
  }
  if (comments.length === 0) {
    await finish('no_comments', { suggestions: [], outcome: 'no_comments', sampled: sampled.length });
    log({ event: 'suggest', runId, outcome: 'no_comments', sampled: sampled.length, jiraCalls: jira.calls(), ms: now() - started });
    return 'suggested';
  }
  const steps = await stepsFor(result, run.projectId, jira);
  const used = await deps.callsUsed(runId);
  const r = await suggestFromComments({ runId, steps, comments, maxCalls: used + SUGGEST_MAX_CALLS }, deps.harness);
  const outcome = r.source === 'llm' ? 'llm' : `fallback:${r.reason}`;
  await finish(outcome, { suggestions: r.suggestions, outcome, sampled: sampled.length });
  log({
    event: 'suggest',
    runId,
    outcome: r.source === 'llm' ? 'suggested' : 'fallback',
    ...(r.source === 'fallback' ? { code: r.reason } : { suggestions: r.suggestions.length, dropped: r.dropped }),
    sampled: sampled.length,
    comments: comments.length,
    jiraCalls: jira.calls(),
    input_tokens: r.usage.tokensIn,
    output_tokens: r.usage.tokensOut,
    ms: now() - started,
  });
  return r.source === 'llm' ? 'suggested' : 'fallback';
}

/**
 * Queues `suggest` for a drafted run when the procedure's setting is on (called by `label` once the run
 * is drafted, and by the setting resolver when the owner turns it on). Never throws: suggestions are
 * optional and must not fail the draft.
 */
export async function queueSuggest(runId: string, procedureId: string, deps: Pick<SuggestDeps, 'enabled' | 'enqueue'>): Promise<boolean> {
  try {
    const id = parseProcedureId(procedureId);
    if (id === null || !(await deps.enabled(id))) return false;
    await deps.enqueue({ runId });
    return true;
  } catch {
    return false;
  }
}

/** Forge consumer: `consumer: [{ key, queue: discovery-suggest, function: discovery-suggest }]`. */
export async function handler(event: { body?: unknown }): Promise<void> {
  const runId = runIdOf(event);
  if (runId === null) return;
  const migrated = await ensureMigrated({ waitMs: 20_000, source: 'discovery-suggest' });
  if (migrated.state !== 'ready') throw new Error(`migrations not ready: ${migrated.state}`);
  await suggestRun(runId, forgeSuggestDeps());
}
