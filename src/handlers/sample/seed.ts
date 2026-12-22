import { AdminError, pathTemplate } from '../../adapters/jira/admin';
import { addSampleComment, createSampleIssue, deniedPermissions, issueStatus, TransitionStepError, sampleCommentTexts, searchSampleIssues, setOption, transitioner, type FoundSampleIssue, type Transitioner } from '../../adapters/jira/sample-issues';
import type { LogFields } from '../../adapters/log';
import {
  claimCase,
  heartbeat,
  listCases,
  markCaseDone,
  reclaimCase,
  setCaseIssue,
  setStepsDone,
  transitionSample,
  batchProgress,
  getBatch,
  transitionBatch,
  type SampleCaseRow,
  type SampleRow,
} from '../../adapters/sql/sample';
import { missingComments, sampleComments } from '../../domain/sample/comments';
import { SAMPLE_LABEL, SEED_PROPERTY, isComplete, planCase, reconcileStepsDone, remainingSteps, stepsDoneFromActivity, type CaseSpec } from '../../domain/sample/plan';
import { missingPermissions, SEED_PERMISSION_KEYS, type SeedPermission } from '../../domain/sample/permissions';
import { activityOfStatus, parseSampleSchema, type SampleSchema } from '../../domain/sample/schema';
import { logEvent, type SampleDeps } from './deps';

/**
 * One seed round of the `sample-queue` consumer (M2-04): claims the next cases, creates and walks
 * them a few at a time, records progress after every transition, then requeues `{ projectId }`
 * until all are done. Team is set before each transition when it changes (BL-01 7653265181), and each
 * step moves to its status by whichever transition reaches it (ADR-0021, 2026-12-22). Cases run in parallel
 * across issues; each case's own calls are sequential, far under the per-issue write limit
 * (20 per 2 s, M0-03), which is how ~50 cases fit the reset budget (BL-01 7653265359).
 */

/**
 * Cases in flight at once (v1.0.3, docs/evidence/judge-path-timing.md). 12 cuts the 52-case seed from
 * 76 to 41 Jira round trips and runs a 10-case simulate batch in one wave (14 to 9). The call count
 * (430) and the points are unchanged; each case's calls stay sequential, so the per-issue write limit
 * is untouched. At about 0.4 s a round trip that is roughly 27 calls/s at peak, far under the burst
 * quotas M0-03 measured (200 to 400; 120 parallel GETs drew no 429). A 429 still requeues after
 * Retry-After (`retryDelay`).
 */
export const SEED_CONCURRENCY = 12;
/** A round stops starting work after this; the function's timeout is far above it. */
export const SEED_ROUND_MS = 120_000;
/** 429: requeue after Jira's Retry-After, bounded so the stall detector never fires on a live run. */
export const MAX_RETRY_DELAY_S = 120;
/**
 * A step Jira didn't let through (an empty transitions list, or a 400 on the transition POST) is
 * retried in a later round, after these delays, before the run fails (ADR-0021, 2026-12-22, update).
 * Two fresh installs failed this way on their first Load sample and their Resume seconds later, while
 * a Load about a minute later went through: a new workflow and its scheme are not usable by the app
 * at once. About 105 s in all, under the 5-minute stall detector (each delay ≤ MAX_RETRY_DELAY_S).
 */
export const STEP_RETRY_DELAYS_S: readonly number[] = [15, 30, 60];
// Only an empty transitions list (`no_transition`) or a 400 is retried; a list without the step's
// status (`workflow_mismatch`) is a schema that won't fix itself, so it fails at once.
const RETRY_CODE = /^retry:([1-9])$/;

interface Round {
  readonly deps: SampleDeps;
  readonly row: SampleRow;
  readonly schema: SampleSchema;
  readonly deadline: number;
  done: number;
  /** Cases this round created or moved; a round that moves nothing fails instead of looping. */
  moved: number;
  found: Promise<Map<number, FoundSampleIssue>> | null;
  /** Transitions by target status, read once per round and work type (ADR-0021, 2026-12-22). */
  readonly moves: Transitioner;
  /** Records progress (cases complete) and liveness. */
  readonly progress: (done: number) => Promise<void>;
  /** Called once a case is complete, before it is marked done (M3-05: queue its conformance check). */
  readonly onComplete: (issueId: string) => Promise<void>;
}

const outOfTime = (r: Round): boolean => r.deps.now() > r.deadline;

/** Issues already in Jira by seed index (one search per round, only when a claim lost its issue). */
function existing(r: Round): Promise<Map<number, FoundSampleIssue>> {
  r.found ??= searchSampleIssues(r.deps.app, r.row.projectId, SAMPLE_LABEL, SEED_PROPERTY).then((all) => {
    const map = new Map<number, FoundSampleIssue>();
    for (const i of all) if (i.index !== null && !map.has(i.index)) map.set(i.index, i);
    return map;
  });
  return r.found;
}

function issueFields(schema: SampleSchema, spec: CaseSpec): Record<string, unknown> {
  const f = schema.fields;
  const first = spec.steps[0];
  const out: Record<string, unknown> = {};
  if (spec.amount !== null) out[f.amount.id] = spec.amount;
  if (spec.accountType !== null) out[f.accountType.id] = { id: f.accountType.options[spec.accountType] };
  if (first !== undefined) out[f.team.id] = { id: f.team.options[first.team] };
  return out;
}

async function create(r: Round, spec: CaseSpec): Promise<string> {
  const { schema, row } = r;
  const issueId = await createSampleIssue(r.deps.app, {
    projectId: row.projectId,
    issueTypeId: spec.kind === 'refund' ? schema.issueTypeId : schema.otherIssueTypeId,
    summary: spec.summary,
    label: SAMPLE_LABEL,
    fields: issueFields(schema, spec),
    property: { key: SEED_PROPERTY, value: { index: spec.index, sampleProjectId: row.projectId } },
  });
  await setCaseIssue(row.projectId, spec.index, issueId, 0, r.deps.sql);
  return issueId;
}

/** The issue and its progress for a case, creating the issue if this run owns the claim; `null` = skip. */
/**
 * A case ready to walk. `teamKnown`: the item's Team is the current step's, so an unchanged Team needs
 * no PUT. True for an item this run created or recorded (a crash between the PUT and the transition
 * leaves either step's team, and the PUT is skipped only when they are equal); false for an item
 * matched from a search, whose progress is only inferred from its status.
 */
interface Ready {
  readonly issueId: string;
  readonly stepsDone: number;
  readonly teamKnown: boolean;
}

/** The issue and its progress for a case, creating the issue if this run owns the claim; `null` = skip. */
async function prepare(r: Round, spec: CaseSpec, c: SampleCaseRow | undefined): Promise<Ready | null> {
  const { deps, row, schema } = r;
  if (c === undefined) {
    if (!(await claimCase(row.projectId, spec.index, row.generation, deps.now(), deps.sql))) return null;
    return { issueId: await create(r, spec), stepsDone: 0, teamKnown: true };
  }
  if (c.issueId === null) {
    const hit = (await existing(r)).get(spec.index);
    if (hit !== undefined) {
      const stepsDone = stepsDoneFromActivity(spec, activityOfStatus(schema, hit.statusId));
      await setCaseIssue(row.projectId, spec.index, hit.issueId, stepsDone, deps.sql);
      return { issueId: hit.issueId, stepsDone, teamKnown: false };
    }
    if (!(await reclaimCase(row.projectId, spec.index, c.claimedGen, row.generation, deps.now(), deps.sql))) return null;
    return { issueId: await create(r, spec), stepsDone: 0, teamKnown: true };
  }
  const current = activityOfStatus(schema, await issueStatus(deps.app, c.issueId));
  const stepsDone = reconcileStepsDone(spec, c.stepsDone, current);
  if (stepsDone !== c.stepsDone) await setStepsDone(row.projectId, spec.index, stepsDone, deps.sql);
  return { issueId: c.issueId, stepsDone, teamKnown: true };
}

/**
 * Posts the case's fictional comments (M3-08) once its steps are walked. Resumable: it reads the
 * issue's comments and posts only the planned ones still missing, so a crash between a post and
 * `markCaseDone` never duplicates one. Cases with no planned comments make no call.
 */
async function comment(r: Round, spec: CaseSpec, issueId: string): Promise<void> {
  const planned = sampleComments(spec.index);
  if (planned.length === 0) return;
  for (const text of missingComments(planned, await sampleCommentTexts(r.deps.app, issueId))) await addSampleComment(r.deps.app, issueId, text);
}

/** Creates (or continues) one case; `true` when it is complete. */
async function seedCase(r: Round, spec: CaseSpec, c: SampleCaseRow | undefined): Promise<boolean> {
  const { deps, row, schema } = r;
  const ready = await prepare(r, spec, c);
  if (ready === null) return false;
  r.moved++;
  let { stepsDone } = ready;
  const issueTypeId = spec.kind === 'refund' ? schema.issueTypeId : schema.otherIssueTypeId;
  // Jira records no history for an unchanged value, so skipping the PUT leaves the event log the same.
  let team = ready.teamKnown ? (spec.steps[stepsDone]?.team ?? null) : null;
  for (const step of remainingSteps(spec, stepsDone)) {
    if (outOfTime(r)) return false;
    if (step.team !== team) await setOption(deps.app, ready.issueId, schema.fields.team.id, schema.fields.team.options[step.team] ?? '');
    team = step.team;
    await r.moves.transitionTo(ready.issueId, issueTypeId, schema.statusIds[step.activity]);
    stepsDone++;
    await setStepsDone(row.projectId, spec.index, stepsDone, deps.sql);
  }
  if (!isComplete(spec, stepsDone)) return false;
  await comment(r, spec, ready.issueId);
  await r.onComplete(ready.issueId);
  await markCaseDone(row.projectId, spec.index, deps.now(), deps.sql);
  r.done++;
  await r.progress(r.done);
  return true;
}

/** Runs `work` over `items` with at most `limit` in flight; the first error stops new work and rethrows. */
async function pool<T>(items: readonly T[], limit: number, work: (item: T) => Promise<unknown>): Promise<void> {
  let next = 0;
  let failed: unknown = null;
  const lane = async (): Promise<void> => {
    while (failed === null && next < items.length) {
      const item = items[next++] as T;
      try {
        await work(item);
      } catch (err: unknown) {
        failed ??= err;
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, lane));
  if (failed !== null) throw failed instanceof Error ? failed : new Error('seed failed');
}

export type RoundResult = 'ready' | 'requeued' | 'failed' | 'skipped';

/** The seed round's preflight found project permissions the app lacks (ADR-0021, 2026-12-22). */
export class MissingPermissionError extends Error {
  readonly code = 'forbidden';
  constructor(readonly missing: readonly SeedPermission[]) {
    super(`missing permissions: ${missing.join(',')}`);
    this.name = 'MissingPermissionError';
  }
}

/** Fails the round before any write when Jira says the app lacks a permission the seeder uses. */
async function preflight(deps: SampleDeps, projectId: string): Promise<void> {
  const missing = missingPermissions(await deniedPermissions(deps.app, projectId, SEED_PERMISSION_KEYS));
  // One line per round, passed or not, so a live check can quote the outcome.
  logEvent(deps, 'sample-seed', 'sample_preflight', { projectId, outcome: missing.length === 0 ? 'ok' : 'missing', ...(missing.length === 0 ? {} : { missing }) });
  if (missing.length > 0) throw new MissingPermissionError(missing);
}

/**
 * The stored error code and the log fields of a failed round. The code carries the HTTP status or the
 * missing permissions for the page (`transition_refused:400`, `forbidden:transition`); the log adds the
 * path as a template and the keys of Jira's `errors` object. Never Jira's message text (ADR-0012).
 */
export interface RoundFailure {
  readonly code: string;
  readonly fields: LogFields;
}

const named = (code: string): RoundFailure => ({ code, fields: { code } });

export function roundFailureOf(err: unknown): RoundFailure {
  if (err instanceof MissingPermissionError) return { code: `forbidden:${err.missing.join(',')}`, fields: { code: 'forbidden', missing: [...err.missing] } };
  if (!(err instanceof AdminError)) return named('other');
  const fields: LogFields = {
    code: err.code,
    jiraPath: pathTemplate(err.path),
    ...(err.status === null ? {} : { httpStatus: err.status }),
    ...(err.errorKeys.length === 0 ? {} : { errorKeys: [...err.errorKeys] }),
    ...(err instanceof TransitionStepError ? { statusId: err.statusId } : {}),
  };
  const withStatus = err.status !== null && err.code !== 'rate_limited' && err.code !== 'forbidden' && err.code !== 'not_found';
  return { code: withStatus ? `${err.code}:${err.status}` : err.code, fields };
}

async function fail(deps: SampleDeps, row: SampleRow, { code, fields }: RoundFailure): Promise<RoundResult> {
  await transitionSample(row.projectId, { from: ['seeding'], to: 'failed', errorCode: code, now: deps.now() }, deps.sql);
  logEvent(deps, 'sample-seed', 'sample_seed_failed', { ...fields, projectId: row.projectId });
  return 'failed';
}

/** Walks the pending seed indexes with bounded concurrency until done or out of time. */
async function walk(r: Round, pending: readonly number[], cases: ReadonlyMap<number, SampleCaseRow>): Promise<void> {
  await pool(pending, SEED_CONCURRENCY, async (i) => {
    const spec = planCase(i);
    if (spec !== null && !outOfTime(r)) await seedCase(r, spec, cases.get(i));
  });
}

const retryDelay = (err: AdminError): number => Math.min(MAX_RETRY_DELAY_S, Math.max(5, err.retryAfter ?? 10));

/** Wall time of a round so far: the round line's `ms`, so `forge logs` shows the seed apart from the queue hop. */
const roundMs = (r: Round): number => Math.max(0, r.deps.now() - (r.deadline - SEED_ROUND_MS));

function newRound(deps: SampleDeps, row: SampleRow, schema: SampleSchema, done: number, hooks: Pick<Round, 'progress' | 'onComplete'>): Round {
  return { deps, row, schema, deadline: deps.now() + SEED_ROUND_MS, done, moved: 0, found: null, moves: transitioner(deps.app), ...hooks };
}

/** Step retries already used by this run: the `retry:<n>` code a seeding row carries between rounds. */
export function stepRetries(row: Pick<SampleRow, 'errorCode'>): number {
  return Number(RETRY_CODE.exec(row.errorCode ?? '')?.[1] ?? 0);
}

const isStepRefusal = (err: unknown): err is TransitionStepError => err instanceof TransitionStepError && (err.code === 'no_transition' || err.status === 400);

/**
 * Requeues the round after the next step-retry delay when Jira didn't let a step through and retries
 * remain; `null` otherwise. The count is kept in the seeding row's error code (`retry:<n>`), so the
 * queue body stays `{ projectId }` (ADR-0005); a Resume starts again from 0. Claims and recorded steps
 * make the next round idempotent, and it reads the transitions afresh.
 */
async function retryStep(deps: SampleDeps, row: SampleRow, r: Round, err: unknown): Promise<RoundResult | null> {
  const used = stepRetries(row);
  const delaySec = STEP_RETRY_DELAYS_S[used];
  if (!isStepRefusal(err) || delaySec === undefined) return null;
  const attempt = used + 1;
  if (!(await transitionSample(row.projectId, { from: ['seeding'], to: 'seeding', errorCode: `retry:${attempt}`, now: deps.now() }, deps.sql))) return 'skipped';
  await heartbeat(row.projectId, r.done, deps.now(), deps.sql);
  await deps.push({ projectId: row.projectId }, delaySec);
  logEvent(deps, 'sample-seed', 'sample_seed_step_retry', { ...roundFailureOf(err).fields, projectId: row.projectId, attempt, delaySec });
  return 'requeued';
}

async function requeueRateLimited(deps: SampleDeps, row: SampleRow, r: Round, err: AdminError): Promise<RoundResult> {
  await heartbeat(row.projectId, r.done, deps.now(), deps.sql);
  await deps.push({ projectId: row.projectId }, retryDelay(err));
  logEvent(deps, 'sample-seed', 'sample_seed_rate_limited', { projectId: row.projectId, delaySec: err.retryAfter ?? undefined });
  return 'requeued';
}

/** One round for a sample in `seeding`. Errors become a resumable `failed`; a 429 requeues with a delay. */
export async function seedRound(deps: SampleDeps, row: SampleRow): Promise<RoundResult> {
  const schema = parseSampleSchema(row.schemaJson === null ? null : (JSON.parse(row.schemaJson) as unknown));
  if (schema === null) return fail(deps, row, named('other'));
  const cases = new Map((await listCases(row.projectId, deps.sql)).map((c) => [c.seedIndex, c]));
  const done = [...cases.values()].filter((c) => c.done && c.seedIndex < row.total).length;
  const r = newRound(deps, row, schema, done, { progress: (n) => heartbeat(row.projectId, n, deps.now(), deps.sql), onComplete: () => Promise.resolve() });
  const pending = Array.from({ length: row.total }, (_, i) => i).filter((i) => cases.get(i)?.done !== true);
  try {
    await preflight(deps, row.projectId);
    await walk(r, pending, cases);
  } catch (err: unknown) {
    if (err instanceof AdminError && err.code === 'rate_limited') return requeueRateLimited(deps, row, r, err);
    const retried = await retryStep(deps, row, r, err);
    if (retried !== null) return retried;
    const failure = roundFailureOf(err);
    return fail(deps, row, isStepRefusal(err) ? { ...failure, fields: { ...failure.fields, attempt: stepRetries(row) } } : failure);
  }
  logEvent(deps, 'sample-seed', 'sample_seed_round', { projectId: row.projectId, cases: r.done, count: row.total, ms: roundMs(r) });
  if (r.done >= row.total) {
    await transitionSample(row.projectId, { from: ['seeding'], to: 'ready', now: deps.now() }, deps.sql);
    return 'ready';
  }
  if (r.moved === 0) return fail(deps, row, named('stalled'));
  // A clean round ends a run of step retries: the next refusal starts counting from 0.
  if (stepRetries(row) > 0) await transitionSample(row.projectId, { from: ['seeding'], to: 'seeding', errorCode: null, now: deps.now() }, deps.sql);
  await heartbeat(row.projectId, r.done, deps.now(), deps.sql);
  await deps.push({ projectId: row.projectId });
  return 'requeued';
}

/** Ends a simulate batch as `failed` (resumable by the next click). */
async function failBatch(deps: SampleDeps, row: SampleRow, batchSeed: number, { code, fields }: RoundFailure): Promise<RoundResult> {
  await transitionBatch(row.projectId, batchSeed, 'running', 'failed', deps.now(), code, deps.sql);
  logEvent(deps, 'sample-seed', 'sample_simulate_failed', { ...fields, projectId: row.projectId });
  return 'failed';
}

/**
 * One round of a "Simulate new work" batch (M3-05) on a `ready` sample: the batch's seed indexes go
 * through the same claims as seeding (resumable, never twice per index), and each case's `{ issueId }`
 * is queued for its conformance check as soon as it resolves. The job carries `{ projectId, batchSeed }`.
 */
export async function simulateRound(deps: SampleDeps, row: SampleRow, batchSeed: number): Promise<RoundResult> {
  const batch = await getBatch(row.projectId, batchSeed, deps.sql);
  if (batch === null || batch.state !== 'running' || row.state !== 'ready') return 'skipped';
  const schema = parseSampleSchema(row.schemaJson === null ? null : (JSON.parse(row.schemaJson) as unknown));
  if (schema === null) return failBatch(deps, row, batchSeed, named('other'));
  const indexes = Array.from({ length: batch.size }, (_, i) => batchSeed + i);
  const cases = new Map((await listCases(row.projectId, deps.sql)).filter((c) => indexes.includes(c.seedIndex)).map((c) => [c.seedIndex, c]));
  const progress = (n: number): Promise<void> => batchProgress(row.projectId, batchSeed, n, deps.now(), deps.sql);
  const r = newRound(deps, row, schema, [...cases.values()].filter((c) => c.done).length, { progress, onComplete: (issueId) => deps.check(issueId) });
  try {
    await walk(r, indexes.filter((i) => cases.get(i)?.done !== true), cases);
  } catch (err: unknown) {
    if (!(err instanceof AdminError && err.code === 'rate_limited')) return failBatch(deps, row, batchSeed, roundFailureOf(err));
    await progress(r.done);
    await deps.push({ projectId: row.projectId, batchSeed }, retryDelay(err));
    logEvent(deps, 'sample-seed', 'sample_simulate_rate_limited', { projectId: row.projectId, delaySec: err.retryAfter ?? undefined });
    return 'requeued';
  }
  logEvent(deps, 'sample-seed', 'sample_simulate_round', { projectId: row.projectId, cases: r.done, count: batch.size, ms: roundMs(r) });
  await progress(r.done);
  if (r.done >= batch.size) {
    await transitionBatch(row.projectId, batchSeed, 'running', 'done', deps.now(), null, deps.sql);
    return 'ready';
  }
  if (r.moved === 0) return failBatch(deps, row, batchSeed, named('stalled'));
  await deps.push({ projectId: row.projectId, batchSeed });
  return 'requeued';
}
