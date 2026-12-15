import { changeRecords, fetchStatusHistories } from '../../adapters/jira/changelog';
import { jiraClient, RateLimited } from '../../adapters/jira/client';
import { attributeFields } from '../../adapters/jira/fields';
import { JiraError, type JiraTransport } from '../../adapters/jira/http';
import { emitVia, metered } from '../../adapters/jira/points';
import { PIPELINE_MAX_ISSUES, searchResolved } from '../../adapters/jira/search';
import { acquireLease, releaseLease } from '../../adapters/kvs/lease';
import { ensureMigrated } from '../../adapters/sql/migrate';
import type { ResolvedRange, RunRow } from '../../adapters/sql/runs';
import { buildDraft } from '../../domain/discovery/draft';
import { buildCase, type Case } from '../../domain/history';
import { parseIssueId, parseIssueTypeId, parseProjectId, type FieldId, type ProcedureId, type RunId } from '../../domain/ids';
import { mine } from '../../domain/mining';
import { isCompound } from '../../domain/rules/condition';
import { caseFacts } from '../../domain/sop/facts';
import {
  COLLECT_QUEUE,
  ERROR,
  errorDetail,
  failRun,
  forgePipelineDeps,
  jsonLog,
  LABEL_QUEUE,
  LEASE_RETRY_SEC,
  MAX_DELAY_SEC,
  MAX_RATE_LIMIT_REQUEUES,
  runIdOf,
  STEP,
  stepper,
  type ErrorCode,
  type PipelineDeps,
  type RunResultV2,
} from './pipeline';

/**
 * The `discovery-collect` consumer (ADR-0005): one invocation fetches, builds the event log in memory
 * and calls `buildDraft()`; only aggregates are stored (ADR-0003). Idempotent on `run.step`: a run
 * already `collected` is acked untouched. A 429 requeues `{ runId }` after `Retry-After` plus jitter.
 */
export type CollectOutcome = 'collected' | 'refused' | 'failed' | 'requeued' | 'noop';

class Stop extends Error {
  constructor(readonly code: ErrorCode) {
    super(code);
  }
}

/**
 * Reads the work type's resolved cases as the app: attribute fields, search, status changelog. With a
 * team field (ADR-0031), the same search and bulkfetch also read it, so each event carries its team;
 * the team field stays out of the attributes unless it already is an attribute field.
 */
export async function collectCases(run: Pick<RunRow, 'projectId' | 'issueTypeId'>, jira: JiraTransport, teamFieldId: FieldId | null = null): Promise<Case[]> {
  const projectId = parseProjectId(run.projectId);
  const issueTypeId = parseIssueTypeId(run.issueTypeId);
  if (projectId === null || issueTypeId === null) throw new Stop(ERROR.internal);
  const fields = await attributeFields(jira);
  const extra = teamFieldId !== null && !fields.includes(teamFieldId);
  const issues = await searchResolved(jira, projectId, issueTypeId, PIPELINE_MAX_ISSUES, extra ? [...fields, teamFieldId] : fields);
  const histories = await fetchStatusHistories(jira, issues.map((i) => i.issueId), teamFieldId === null ? [] : [teamFieldId]);
  return issues.flatMap((issue) => {
    const issueId = parseIssueId(issue.issueId);
    if (issueId === null) return [];
    const changes = changeRecords(issue, histories.get(issue.issueId) ?? [], teamFieldId);
    const attributes = extra ? Object.fromEntries(Object.entries(issue.attributes).filter(([k]) => k !== teamFieldId)) : issue.attributes;
    return [buildCase({ issueId, projectId, issueTypeId, resolvedAt: issue.resolvedAt, attributes, changes, teamFieldId })];
  });
}

/** The project's team field (ADR-0031), failing soft to none: a lookup error never fails the run. */
async function teamFieldOf(projectId: string, deps: PipelineDeps, log: (line: Record<string, unknown>) => void, runId: string): Promise<FieldId | null> {
  if (deps.teamField === undefined) return null;
  try {
    return await deps.teamField(projectId);
  } catch (err: unknown) {
    log({ event: 'collect', runId, outcome: 'team_field_failed', code: err instanceof Error ? err.name : 'unknown' });
    return null;
  }
}

/** Earliest and latest resolution time of the cases (the review header's date range), or null. */
export function resolvedRange(cases: readonly Case[]): ResolvedRange | null {
  if (cases.length === 0) return null;
  const times = cases.map((c) => c.resolvedAt);
  return { from: Math.min(...times), to: Math.max(...times) };
}

/** The `run_result` for a log: the draft plus mining aggregates, or the refusal with its counts. */
export function resultFor(cases: readonly Case[], run: Pick<RunRow, 'id' | 'procedureId'>): RunResultV2 {
  const ids = { runId: run.id as RunId, procedureId: run.procedureId as ProcedureId };
  const draft = buildDraft(cases, ids);
  if ('steps' in draft) {
    const m = mine(cases);
    const ruleFields = [...new Set(draft.branches.flatMap((b) => (b.kind !== 'rule' ? [] : isCompound(b.rule) ? b.rule.all.map((c) => c.fieldId) : [b.rule.fieldId])))];
    const facts = caseFacts(cases, ruleFields);
    const mining = m.kind === 'mined' ? { variants: m.variants, outliers: m.outliers, reworkLoops: m.reworkLoops, filteredEdges: m.filteredEdges, facts } : { variants: [], outliers: [], reworkLoops: [], filteredEdges: [], facts };
    return { version: 2, kind: 'draft', cases: cases.length, draft, mining };
  }
  if (draft.kind === 'not-enough-signal') return { version: 2, kind: 'not-enough-signal', cases: cases.length, refusal: draft };
  return { version: 2, kind: 'no-dominant-path', cases: cases.length, refusal: { N: draft.N, variants: draft.variants, outliers: draft.outliers } };
}

function codeOf(err: unknown): ErrorCode {
  if (err instanceof Stop) return err.code;
  if (err instanceof JiraError) return err.code === 'timeout' ? ERROR.timeout : err.code === 'rate_limited' ? ERROR.rateLimited : ERROR.jira;
  return ERROR.internal;
}

export async function collectRun(runId: string, deps: PipelineDeps): Promise<CollectOutcome> {
  const { store, now = Date.now, random = Math.random, log = jsonLog } = deps;
  const run = await store.getRun(runId);
  if (run === null || run.state === 'drafted' || run.state === 'failed' || run.step !== null) return 'noop';
  if ((await acquireLease(runId, deps.lease)) === 'held') {
    await deps.enqueue(COLLECT_QUEUE, { runId }, LEASE_RETRY_SEC + Math.floor(random() * 30));
    log({ event: 'collect', runId, outcome: 'lease_held' });
    return 'requeued';
  }
  const flow = stepper(store, run, now);
  const started = now();
  const jira = jiraClient(metered(deps.jira, { flow: 'discovery', runId, emit: emitVia(log), now }), { random });
  const attempt = await store.startStep(runId, 'collect', started);
  try {
    if (flow.state === 'queued') await flow.advance('start');
    const cases = await collectCases(run, jira, await teamFieldOf(run.projectId, deps, log, runId));
    const mineStarted = now();
    const result = resultFor(cases, run);
    const mineMs = now() - mineStarted;
    await store.writeResult(runId, JSON.stringify(result), now());
    const range = resolvedRange(cases);
    if (range !== null) await store.writeRange(runId, range, now());
    if (result.kind !== 'draft') {
      const code = result.kind === 'not-enough-signal' ? ERROR.notEnoughSignal : ERROR.noDominantPath;
      await failRun(store, run, flow, code, result.kind);
      await store.finishStep(runId, 'collect', { at: now(), outcome: result.kind, jiraCalls: jira.calls(), casesN: cases.length });
      log({ event: 'collect', runId, outcome: result.kind, cases: cases.length, jiraCalls: jira.calls(), ms: now() - started });
      return 'refused';
    }
    if (!(await flow.advance('collected', { step: STEP.collected, casesN: cases.length, collectMs: mineStarted - started, mineMs }))) return 'noop';
    await store.finishStep(runId, 'collect', { at: now(), outcome: 'collected', jiraCalls: jira.calls(), casesN: cases.length });
    await deps.enqueue(LABEL_QUEUE, { runId });
    log({ event: 'collect', runId, outcome: 'collected', cases: cases.length, steps: result.draft.steps.length, jiraCalls: jira.calls(), ms: now() - started });
    return 'collected';
  } catch (err: unknown) {
    if (err instanceof RateLimited && attempt <= MAX_RATE_LIMIT_REQUEUES) {
      const delay = Math.min(MAX_DELAY_SEC, err.retryAfterSec + 1 + Math.floor(random() * 10));
      await store.finishStep(runId, 'collect', { at: now(), outcome: 'rate_limited', jiraCalls: jira.calls() });
      await deps.enqueue(COLLECT_QUEUE, { runId }, delay);
      log({ event: 'collect', runId, outcome: 'rate_limited', attempt, delaySec: delay, jiraCalls: jira.calls() });
      return 'requeued';
    }
    const code = err instanceof RateLimited ? ERROR.rateLimited : codeOf(err);
    await failRun(store, run, flow, code, errorDetail(err, code));
    await store.finishStep(runId, 'collect', { at: now(), outcome: code, jiraCalls: jira.calls() });
    log({ event: 'collect', runId, outcome: 'failed', code, attempt, jiraCalls: jira.calls(), ms: now() - started });
    return 'failed';
  } finally {
    await releaseLease(runId, deps.lease);
  }
}

/** Forge consumer: `consumer: [{ key, queue: discovery-queue, function: discovery-collect }]`. */
export async function handler(event: { body?: unknown }): Promise<void> {
  const runId = runIdOf(event);
  if (runId === null) return;
  const migrated = await ensureMigrated({ waitMs: 20_000, source: 'discovery-collect' });
  if (migrated.state !== 'ready') throw new Error(`migrations not ready: ${migrated.state}`);
  await collectRun(runId, forgePipelineDeps());
}
