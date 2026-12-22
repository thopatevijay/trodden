import { AdminError, StatusNameError, createProject, ensureProjectAdmin, findFreeKey, findTaggedProjects } from '../../adapters/jira/admin';
import { searchSampleIssues } from '../../adapters/jira/sample-issues';
import { getCurrent, procedureForWorkType } from '../../adapters/sql/versions';
import {
  adoptCase,
  countDoneBatches,
  getBatch,
  insertBatch,
  latestBatch,
  transitionBatch,
  type BatchState,
  type SampleBatchRow,
  getLatestSample,
  getSample,
  heartbeat,
  insertSample,
  listObjects,
  recordObject,
  transitionSample,
  type SampleRow,
} from '../../adapters/sql/sample';
import { GROUND_TRUTH_ID } from '../../domain/sample/refund-ground-truth';
import { PROJECT_PROPERTY, RESOLVED_CASES, SAMPLE_LABEL, SAMPLE_TOTAL, SAMPLE_WORK_TYPE, SEED_PROPERTY, planCase, sampleKeyCandidates, stepsDoneFromActivity } from '../../domain/sample/plan';
import { activityOfStatus, parseSampleProperty, parseSampleSchema, type SampleProperty, type SampleSchema } from '../../domain/sample/schema';
import { nextBatchSeed, SIMULATE_BATCH_SIZE, SIMULATE_SKIPS } from '../../domain/sample/simulate';
import { failureOf, isStalled, STALL_MS, viewOf, type FailureDetail, type FailureReason } from '../../domain/sample/state';
import { logEvent, type SampleDeps } from './deps';
import { DeadlineError, ensureSampleSchema, writeProperty } from './schema';
import { roundFailureOf } from './seed';
import type { LogFields } from '../../adapters/log';

/**
 * The admin page's sample actions (M2-04), behind the `sample.*` resolvers. Each returns the page's
 * view of the sample, so the UI renders whatever the server decided.
 */

export type SampleStatus =
  | { readonly ok: true; readonly state: 'none' }
  | { readonly ok: true; readonly state: 'previous'; readonly key: string; readonly canAdopt: boolean }
  | { readonly ok: true; readonly state: 'seeding' | 'removing'; readonly key: string; readonly done: number; readonly total: number }
  | { readonly ok: true; readonly state: 'ready'; readonly key: string; readonly cases: number; readonly workType: string; readonly simulation: SimulationView }
  | { readonly ok: true; readonly state: 'failed'; readonly key: string; readonly done: number; readonly total: number; readonly reason: FailureReason; readonly during: 'seeding' | 'removing'; readonly detail?: FailureDetail }
  | { readonly ok: true; readonly state: 'removed'; readonly key: string };

export type SampleError = { readonly ok: false; readonly error: 'setting_up' | 'exists' | 'no_free_key' | 'not_allowed' | 'jira' | 'not_ready' | 'no_version' };

/** The newest simulate batch as the admin page shows it; a stalled one reads as failed. */
export interface BatchView {
  readonly state: BatchState;
  readonly done: number;
  readonly total: number;
  readonly failed: FailureReason | null;
  /** The HTTP status or missing permissions behind `failed`, when known (ADR-0021, 2026-12-22). */
  readonly detail?: FailureDetail;
}

/**
 * "Simulate new work" on a ready sample (M3-05): unavailable until the sample procedure has an
 * approved version; otherwise the newest batch, if any. Counts only: no durations (seed-time data).
 */
export type SimulationView =
  | { readonly available: false; readonly reason: 'no_version'; readonly size: number; readonly skips: number }
  | { readonly available: true; readonly size: number; readonly skips: number; readonly batch: BatchView | null };

/** Resolver budget is 25 s: the schema stops starting calls after this and stays resumable. */
export const SCHEMA_BUDGET_MS = 18_000;

const live = (row: SampleRow | null): row is SampleRow => row !== null && row.state !== 'removed';

async function removingTotal(deps: SampleDeps, row: SampleRow): Promise<number> {
  return (await listObjects(row.projectId, deps.sql)).length;
}

/** A previous install's tagged project with no live row here, if any. */
async function previousProject(deps: SampleDeps): Promise<SampleProperty | null> {
  for (const p of await findTaggedProjects(deps.user, PROJECT_PROPERTY)) {
    const prop = parseSampleProperty(p.property);
    if (prop === null || prop.projectId !== p.projectId) continue;
    if (!live(await getSample(p.projectId, deps.sql))) return prop;
  }
  return null;
}

export async function sampleStatus(deps: SampleDeps): Promise<SampleStatus | SampleError> {
  if ((await deps.migrate()).state !== 'ready') return { ok: false, error: 'setting_up' };
  const row = await getLatestSample(deps.sql);
  if (row === null || row.state === 'removed') {
    const prev = await previousProject(deps);
    if (prev !== null) return { ok: true, state: 'previous', key: prev.projectKey, canAdopt: prev.schema !== null };
    return row === null ? { ok: true, state: 'none' } : { ok: true, state: 'removed', key: row.projectKey };
  }
  const view = viewOf(row, deps.now());
  const key = row.projectKey;
  if (view.state === 'ready') return { ok: true, state: 'ready', key, cases: RESOLVED_CASES, workType: SAMPLE_WORK_TYPE, simulation: await simulationOf(deps, row) };
  if (view.state === 'removed') return { ok: true, state: 'removed', key };
  const removing = view.state === 'removing' || (view.state === 'failed' && view.during === 'removing');
  const total = removing ? await removingTotal(deps, row) : row.total;
  const done = Math.min(row.seedIndex, total);
  if (view.state === 'failed') return { ok: true, state: 'failed', key, done, total, reason: view.reason, during: view.during, ...(view.detail === undefined ? {} : { detail: view.detail }) };
  return { ok: true, state: view.state, key, done, total };
}

/** Whether the sample procedure (the refund work type in the sample project) has a current version. */
async function hasApprovedVersion(deps: SampleDeps, row: SampleRow): Promise<boolean> {
  const schema = parseSampleSchema(row.schemaJson === null ? null : (JSON.parse(row.schemaJson) as unknown));
  if (schema === null) return false;
  const procedureId = await procedureForWorkType(row.projectId, schema.issueTypeId, deps.sql);
  return procedureId !== null && (await getCurrent(procedureId, deps.sql)) !== null;
}

const isStalledBatch = (b: SampleBatchRow, now: number): boolean => b.state === 'running' && now - b.updatedAt > STALL_MS;

async function simulationOf(deps: SampleDeps, row: SampleRow): Promise<SimulationView> {
  if (!(await hasApprovedVersion(deps, row))) return { available: false, reason: 'no_version', size: SIMULATE_BATCH_SIZE, skips: SIMULATE_SKIPS };
  const b = await latestBatch(row.projectId, deps.sql);
  if (b === null) return { available: true, size: SIMULATE_BATCH_SIZE, skips: SIMULATE_SKIPS, batch: null };
  const stalled = isStalledBatch(b, deps.now());
  const f = !stalled && b.state === 'failed' ? failureOf(b.errorCode) : null;
  const batch: BatchView = { state: stalled ? 'failed' : b.state, done: b.done, total: b.size, failed: stalled ? 'stalled' : (f?.reason ?? null), ...(f?.detail === undefined ? {} : { detail: f.detail }) };
  return { available: true, size: SIMULATE_BATCH_SIZE, skips: SIMULATE_SKIPS, batch };
}

/**
 * "Simulate new work" (M3-05): starts the next batch on a ready sample whose procedure has an
 * approved version. A batch is claimed by its seed (UNIQUE `<projectId>:<batchSeed>`): a click while
 * one runs computes the same seed and starts nothing; a failed or stalled batch is resumed instead.
 */
export async function simulateSample(deps: SampleDeps, accountId: string): Promise<SampleStatus | SampleError> {
  if ((await deps.migrate()).state !== 'ready') return { ok: false, error: 'setting_up' };
  const row = await getLatestSample(deps.sql);
  if (!live(row) || viewOf(row, deps.now()).state !== 'ready') return { ok: false, error: 'not_ready' };
  if (!(await hasApprovedVersion(deps, row))) return { ok: false, error: 'no_version' };
  const seed = nextBatchSeed(await countDoneBatches(row.projectId, deps.sql), SAMPLE_TOTAL);
  const now = deps.now();
  if (await insertBatch(row.projectId, seed, SIMULATE_BATCH_SIZE, accountId, now, deps.sql)) {
    await deps.push({ projectId: row.projectId, batchSeed: seed });
    logEvent(deps, 'sample', 'sample_simulate_started', { projectId: row.projectId, count: SIMULATE_BATCH_SIZE });
    return sampleStatus(deps);
  }
  const existing = await getBatch(row.projectId, seed, deps.sql);
  const resumable = existing !== null && (existing.state === 'failed' || isStalledBatch(existing, now));
  if (resumable && (await transitionBatch(row.projectId, seed, existing.state, 'running', now, null, deps.sql))) await deps.push({ projectId: row.projectId, batchSeed: seed });
  return sampleStatus(deps);
}

const errorCode = (err: unknown): string => (err instanceof DeadlineError ? 'stalled' : err instanceof StatusNameError ? err.code : roundFailureOf(err).code);
/** Log fields of a schema failure: the code, and for a Jira error its status, path template and error keys (ADR-0021, 2026-12-22). */
const errorFields = (err: unknown): LogFields => (err instanceof AdminError ? roundFailureOf(err).fields : { code: errorCode(err) });

/**
 * Makes the clicking site admin a project admin of the sample (ADR-0030), so they can assign an owner
 * and approve. `accountId` is the resolver's context account; `projectId` is the app's own sample.
 * Idempotent (read before write) and never fatal: a failure is logged and the load goes on.
 */
async function grantLoaderAdmin(deps: SampleDeps, projectId: string, accountId: string): Promise<void> {
  try {
    const outcome = await ensureProjectAdmin(deps.user, projectId, accountId);
    if (outcome === 'no_role') logEvent(deps, 'sample', 'sample_admin_grant_failed', { projectId, code: outcome });
    else logEvent(deps, 'sample', 'sample_admin_granted', { projectId, outcome });
  } catch (err: unknown) {
    logEvent(deps, 'sample', 'sample_admin_grant_failed', { projectId, code: errorCode(err) });
  }
}

/** Runs the schema, then starts seeding; any failure leaves a resumable `failed` row. */
async function schemaThenSeed(deps: SampleDeps, row: Pick<SampleRow, 'projectId' | 'projectKey'>, deadline: number): Promise<void> {
  try {
    await ensureSampleSchema(deps, row.projectId, row.projectKey, deadline);
  } catch (err: unknown) {
    await transitionSample(row.projectId, { from: ['schema'], to: 'failed', errorCode: errorCode(err), now: deps.now() }, deps.sql);
    logEvent(deps, 'sample', 'sample_schema_failed', { ...errorFields(err), projectId: row.projectId });
    return;
  }
  if (await transitionSample(row.projectId, { from: ['schema'], to: 'seeding', bumpGeneration: true, now: deps.now() }, deps.sql)) await deps.push({ projectId: row.projectId });
}

/** "Load sample": picks the first free key, creates the project as the admin, records it, builds the schema. */
export async function loadSample(deps: SampleDeps, accountId: string): Promise<SampleStatus | SampleError> {
  if ((await deps.migrate()).state !== 'ready') return { ok: false, error: 'setting_up' };
  if (live(await getLatestSample(deps.sql))) return { ok: false, error: 'exists' };
  const deadline = deps.now() + SCHEMA_BUDGET_MS;
  let projectId: string;
  let key: string | null;
  try {
    key = await findFreeKey(deps.user, sampleKeyCandidates());
    if (key === null) return { ok: false, error: 'no_free_key' };
    projectId = await createProject(deps.user, key, accountId);
  } catch (err: unknown) {
    logEvent(deps, 'sample', 'sample_project_failed', { code: errorCode(err) });
    return { ok: false, error: err instanceof AdminError && err.code === 'forbidden' ? 'not_allowed' : 'jira' };
  }
  const now = deps.now();
  await insertSample({ projectId, projectKey: key, state: 'schema', total: SAMPLE_TOTAL, groundTruth: GROUND_TRUTH_ID, schemaJson: null, createdBy: accountId, now }, deps.sql);
  await recordObject(projectId, 'project', projectId, now, deps.sql);
  await grantLoaderAdmin(deps, projectId, accountId);
  try {
    await writeProperty(deps, deps.user, projectId, key, null);
  } catch (err: unknown) {
    await transitionSample(projectId, { from: ['schema'], to: 'failed', errorCode: errorCode(err), now: deps.now() }, deps.sql);
    return sampleStatus(deps);
  }
  await schemaThenSeed(deps, { projectId, projectKey: key }, deadline);
  return sampleStatus(deps);
}

/** "Resume": a failed or stalled load continues from what is recorded; the schema step reruns if unfinished. */
export async function resumeSample(deps: SampleDeps, accountId: string): Promise<SampleStatus | SampleError> {
  if ((await deps.migrate()).state !== 'ready') return { ok: false, error: 'setting_up' };
  const row = await getLatestSample(deps.sql);
  if (!live(row)) return { ok: false, error: 'exists' };
  const view = viewOf(row, deps.now());
  if (view.state !== 'failed' || view.during !== 'seeding') return sampleStatus(deps);
  await grantLoaderAdmin(deps, row.projectId, accountId);
  const from = isStalled(row, deps.now()) ? (['failed', 'schema', 'seeding'] as const) : (['failed'] as const);
  if (row.schemaJson === null) {
    if (await transitionSample(row.projectId, { from, to: 'schema', now: deps.now() }, deps.sql)) await schemaThenSeed(deps, row, deps.now() + SCHEMA_BUDGET_MS);
  } else if (await transitionSample(row.projectId, { from, to: 'seeding', bumpGeneration: true, now: deps.now() }, deps.sql)) {
    await deps.push({ projectId: row.projectId });
  }
  return sampleStatus(deps);
}

async function insertFromProperty(deps: SampleDeps, prop: SampleProperty, accountId: string, state: 'removing' | 'seeding' | 'ready', done: number): Promise<void> {
  const now = deps.now();
  await insertSample(
    { projectId: prop.projectId, projectKey: prop.projectKey, state, total: SAMPLE_TOTAL, groundTruth: GROUND_TRUTH_ID, schemaJson: prop.schema === null ? null : JSON.stringify(prop.schema), createdBy: accountId, now, seedIndex: done },
    deps.sql,
  );
  await recordObject(prop.projectId, 'project', prop.projectId, now, deps.sql);
  for (const o of prop.objects) await recordObject(prop.projectId, o.kind, o.id, now, deps.sql);
}

/** "Remove sample" (or "Delete it" for a previous install's project): hands the work to the consumer. */
export async function removeSample(deps: SampleDeps, accountId: string): Promise<SampleStatus | SampleError> {
  if ((await deps.migrate()).state !== 'ready') return { ok: false, error: 'setting_up' };
  const row = await getLatestSample(deps.sql);
  if (live(row)) {
    const stalled = isStalled(row, deps.now());
    const from = stalled ? (['ready', 'failed', 'schema', 'seeding', 'removing'] as const) : (['ready', 'failed'] as const);
    if (await transitionSample(row.projectId, { from, to: 'removing', now: deps.now() }, deps.sql)) {
      await heartbeat(row.projectId, 0, deps.now(), deps.sql);
      await deps.push({ projectId: row.projectId });
    }
    return sampleStatus(deps);
  }
  const prev = await previousProject(deps);
  if (prev === null) return sampleStatus(deps);
  await insertFromProperty(deps, prev, accountId, 'removing', 0);
  await deps.push({ projectId: prev.projectId });
  return sampleStatus(deps);
}

/** Progress of each tagged issue, rebuilt from Jira (adopt after a reinstall). */
async function reconcile(deps: SampleDeps, schema: SampleSchema): Promise<number> {
  let done = 0;
  const seen = new Set<number>();
  for (const issue of await searchSampleIssues(deps.user, schema.projectId, SAMPLE_LABEL, SEED_PROPERTY)) {
    const spec = issue.index === null ? null : planCase(issue.index);
    if (spec === null || seen.has(spec.index)) continue;
    seen.add(spec.index);
    const activity = activityOfStatus(schema, issue.statusId);
    const last = spec.steps.length - 1;
    const complete = spec.resolved ? issue.resolved && activity === spec.steps[last]?.activity : activity === spec.steps[last]?.activity;
    const stepsDone = complete ? last : stepsDoneFromActivity(spec, activity);
    await adoptCase(schema.projectId, spec.index, issue.issueId, stepsDone, complete, deps.now(), deps.sql);
    if (complete && spec.index < SAMPLE_TOTAL) done++;
  }
  return done;
}

/** "Use this sample": adopts a previous install's tagged project; an unfinished one becomes resumable. */
export async function adoptSample(deps: SampleDeps, accountId: string): Promise<SampleStatus | SampleError> {
  if ((await deps.migrate()).state !== 'ready') return { ok: false, error: 'setting_up' };
  if (live(await getLatestSample(deps.sql))) return { ok: false, error: 'exists' };
  const prev = await previousProject(deps);
  if (prev === null || prev.schema === null) return sampleStatus(deps);
  await insertFromProperty(deps, prev, accountId, 'seeding', 0);
  await grantLoaderAdmin(deps, prev.projectId, accountId);
  const done = await reconcile(deps, prev.schema);
  await heartbeat(prev.projectId, done, deps.now(), deps.sql);
  const to = done >= SAMPLE_TOTAL ? 'ready' : 'failed';
  await transitionSample(prev.projectId, { from: ['seeding'], to, errorCode: to === 'failed' ? 'stalled' : null, now: deps.now() }, deps.sql);
  logEvent(deps, 'sample', 'sample_adopted', { projectId: prev.projectId, cases: done });
  return sampleStatus(deps);
}
