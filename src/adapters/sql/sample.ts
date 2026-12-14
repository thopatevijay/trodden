import { parseFieldId, type FieldId } from '../../domain/ids';
import { parseSampleSchema } from '../../domain/sample/schema';
import { execute, query, type ClientOptions } from './client';

/**
 * The sample workspace's rows (ADR-0021, M2-04): `sample`, `sample_case`, `sample_object`. Forge SQL
 * runs one statement per call, so every write is a single guarded statement: an `INSERT IGNORE` on
 * the primary key (a claim), or an `UPDATE … WHERE state IN (…)` (a compare-and-set). Rows hold IDs
 * and counts only, never names or account details beyond the starting admin's account ID.
 */

export const SAMPLE_STATES = ['schema', 'seeding', 'ready', 'failed', 'removing', 'removed'] as const;
export type SampleState = (typeof SAMPLE_STATES)[number];

export interface SampleRow {
  readonly projectId: string;
  readonly projectKey: string;
  readonly state: SampleState;
  readonly seedIndex: number;
  readonly total: number;
  readonly groundTruth: string;
  readonly generation: number;
  readonly schemaJson: string | null;
  readonly errorCode: string | null;
  readonly createdAt: number;
  readonly updatedAt: number;
}

export interface SampleCaseRow {
  readonly seedIndex: number;
  readonly issueId: string | null;
  readonly stepsDone: number;
  readonly claimedGen: number;
  readonly done: boolean;
}

export interface SampleObjectRow {
  readonly kind: string;
  readonly objectId: string;
  readonly removed: boolean;
}

type Raw = Record<string, unknown>;
const num = (v: unknown): number => Number(v ?? 0);
const strOrNull = (v: unknown): string | null => (v === null || v === undefined ? null : typeof v === 'string' ? v : JSON.stringify(v));

const SAMPLE_COLUMNS = 'project_id, project_key, state, seed_index, total, ground_truth, generation, schema_json, error_code, created_at, updated_at';

function toSample(r: Raw): SampleRow {
  return {
    projectId: String(r.project_id),
    projectKey: String(r.project_key),
    state: String(r.state) as SampleState,
    seedIndex: num(r.seed_index),
    total: num(r.total),
    groundTruth: String(r.ground_truth),
    generation: num(r.generation),
    schemaJson: strOrNull(r.schema_json),
    errorCode: strOrNull(r.error_code),
    createdAt: num(r.created_at),
    updatedAt: num(r.updated_at),
  };
}

export async function getSample(projectId: string, o: ClientOptions = {}): Promise<SampleRow | null> {
  const rows = await query<Raw>(`SELECT ${SAMPLE_COLUMNS} FROM sample WHERE project_id = ?`, [projectId], o);
  return rows[0] === undefined ? null : toSample(rows[0]);
}

/** The most recent sample row, removed or not (the admin page shows "removed" from it). */
export async function getLatestSample(o: ClientOptions = {}): Promise<SampleRow | null> {
  const rows = await query<Raw>(`SELECT ${SAMPLE_COLUMNS} FROM sample ORDER BY created_at DESC, project_id DESC LIMIT 1`, [], o);
  return rows[0] === undefined ? null : toSample(rows[0]);
}

/**
 * The project's team field (ADR-0031): the Team field the app created for the sample, from its stored
 * schema; null for any other project, a removed sample, or a schema that does not parse.
 */
export async function sampleTeamField(projectId: string, o: ClientOptions = {}): Promise<FieldId | null> {
  const row = await getSample(projectId, o);
  if (row === null || row.state === 'removed' || row.schemaJson === null) return null;
  let raw: unknown;
  try {
    raw = JSON.parse(row.schemaJson);
  } catch {
    return null;
  }
  const schema = parseSampleSchema(raw);
  return schema === null || schema.projectId !== projectId ? null : parseFieldId(schema.fields.team.id);
}

/** True when the project is a live sample project (M2-07 hides durations: `isSample`). */
export async function isSampleProject(projectId: string, o: ClientOptions = {}): Promise<boolean> {
  const rows = await query<Raw>("SELECT project_id FROM sample WHERE project_id = ? AND state <> 'removed'", [projectId], o);
  return rows.length > 0;
}

export interface NewSample {
  readonly projectId: string;
  readonly projectKey: string;
  readonly state: SampleState;
  readonly total: number;
  readonly groundTruth: string;
  readonly schemaJson: string | null;
  readonly createdBy: string;
  readonly now: number;
  /** Cases already done (adopt); default 0. */
  readonly seedIndex?: number;
}

/** Inserts the row once; a second insert for the same project does nothing (`false`). */
export async function insertSample(s: NewSample, o: ClientOptions = {}): Promise<boolean> {
  const { affectedRows } = await execute(
    'INSERT IGNORE INTO sample (project_id, project_key, state, seed_index, total, ground_truth, generation, schema_json, error_code, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, 1, ?, NULL, ?, ?, ?)',
    [s.projectId, s.projectKey, s.state, s.seedIndex ?? 0, s.total, s.groundTruth, s.schemaJson, s.createdBy, s.now, s.now],
    o,
  );
  return affectedRows > 0;
}

export async function setSchema(projectId: string, schemaJson: string, now: number, o: ClientOptions = {}): Promise<void> {
  await execute('UPDATE sample SET schema_json = ?, updated_at = ? WHERE project_id = ?', [schemaJson, now, projectId], o);
}

export interface Transition {
  readonly from: readonly SampleState[];
  readonly to: SampleState;
  readonly errorCode?: string | null;
  /** A resume starts a new generation, so claims left by a dead run can be taken over. */
  readonly bumpGeneration?: boolean;
  readonly now: number;
}

/** Compare-and-set on `state`: `true` only when this call moved the row. */
export async function transitionSample(projectId: string, t: Transition, o: ClientOptions = {}): Promise<boolean> {
  const marks = t.from.map(() => '?').join(', ');
  const { affectedRows } = await execute(
    `UPDATE sample SET state = ?, error_code = ?, generation = generation + ?, updated_at = ? WHERE project_id = ? AND state IN (${marks})`,
    [t.to, t.errorCode ?? null, t.bumpGeneration === true ? 1 : 0, t.now, projectId, ...t.from],
    o,
  );
  return affectedRows > 0;
}

/** Progress and liveness while seeding or removing: the admin page's count, and the stall detector. */
export async function heartbeat(projectId: string, seedIndex: number, now: number, o: ClientOptions = {}): Promise<void> {
  await execute("UPDATE sample SET seed_index = ?, updated_at = ? WHERE project_id = ? AND state IN ('seeding', 'removing')", [seedIndex, now, projectId], o);
}

// ---- sample_case ----------------------------------------------------------------------------------

const caseId = (projectId: string, index: number): string => `${projectId}:${index}`;

export async function listCases(projectId: string, o: ClientOptions = {}): Promise<SampleCaseRow[]> {
  const rows = await query<Raw>('SELECT seed_index, issue_id, steps_done, claimed_gen, done_at FROM sample_case WHERE project_id = ? ORDER BY seed_index', [projectId], o);
  return rows.map((r) => ({
    seedIndex: num(r.seed_index),
    issueId: strOrNull(r.issue_id),
    stepsDone: num(r.steps_done),
    claimedGen: num(r.claimed_gen),
    done: r.done_at !== null && r.done_at !== undefined,
  }));
}

/** Claims a seed index for a generation; `false` when it is already claimed. */
export async function claimCase(projectId: string, index: number, generation: number, now: number, o: ClientOptions = {}): Promise<boolean> {
  const { affectedRows } = await execute(
    'INSERT IGNORE INTO sample_case (id, project_id, seed_index, issue_id, steps_done, claimed_gen, claimed_at, done_at) VALUES (?, ?, ?, NULL, 0, ?, ?, NULL)',
    [caseId(projectId, index), projectId, index, generation, now],
    o,
  );
  return affectedRows > 0;
}

/** Takes over a claim a dead run left without an issue; only one caller wins. */
export async function reclaimCase(projectId: string, index: number, fromGen: number, toGen: number, now: number, o: ClientOptions = {}): Promise<boolean> {
  const { affectedRows } = await execute(
    'UPDATE sample_case SET claimed_gen = ?, claimed_at = ? WHERE id = ? AND claimed_gen = ? AND issue_id IS NULL',
    [toGen, now, caseId(projectId, index), fromGen],
    o,
  );
  return affectedRows > 0;
}

export async function setCaseIssue(projectId: string, index: number, issueId: string, stepsDone: number, o: ClientOptions = {}): Promise<void> {
  await execute('UPDATE sample_case SET issue_id = ?, steps_done = ? WHERE id = ? AND issue_id IS NULL', [issueId, stepsDone, caseId(projectId, index)], o);
}

/** Progress only moves forward. */
export async function setStepsDone(projectId: string, index: number, stepsDone: number, o: ClientOptions = {}): Promise<void> {
  await execute('UPDATE sample_case SET steps_done = ? WHERE id = ? AND steps_done < ?', [stepsDone, caseId(projectId, index), stepsDone], o);
}

export async function markCaseDone(projectId: string, index: number, now: number, o: ClientOptions = {}): Promise<void> {
  await execute('UPDATE sample_case SET done_at = ? WHERE id = ? AND done_at IS NULL', [now, caseId(projectId, index)], o);
}

/** Adopt: records an issue found in Jira as a claimed case with its progress. */
export async function adoptCase(projectId: string, index: number, issueId: string, stepsDone: number, done: boolean, now: number, o: ClientOptions = {}): Promise<void> {
  await execute(
    'INSERT IGNORE INTO sample_case (id, project_id, seed_index, issue_id, steps_done, claimed_gen, claimed_at, done_at) VALUES (?, ?, ?, ?, ?, 1, ?, ?)',
    [caseId(projectId, index), projectId, index, issueId, stepsDone, now, done ? now : null],
    o,
  );
}

// ---- sample_object --------------------------------------------------------------------------------

const objectKey = (projectId: string, kind: string, objectId: string): string => `${projectId}:${kind}:${objectId}`;

export async function recordObject(projectId: string, kind: string, objectId: string, now: number, o: ClientOptions = {}): Promise<void> {
  await execute(
    'INSERT IGNORE INTO sample_object (id, project_id, kind, object_id, created_at, removed_at) VALUES (?, ?, ?, ?, ?, NULL)',
    [objectKey(projectId, kind, objectId), projectId, kind, objectId, now],
    o,
  );
}

export async function listObjects(projectId: string, o: ClientOptions = {}): Promise<SampleObjectRow[]> {
  const rows = await query<Raw>('SELECT kind, object_id, removed_at FROM sample_object WHERE project_id = ? ORDER BY created_at, id', [projectId], o);
  return rows.map((r) => ({ kind: String(r.kind), objectId: String(r.object_id), removed: r.removed_at !== null && r.removed_at !== undefined }));
}

export async function markObjectRemoved(projectId: string, kind: string, objectId: string, now: number, o: ClientOptions = {}): Promise<void> {
  await execute('UPDATE sample_object SET removed_at = ? WHERE id = ? AND removed_at IS NULL', [now, objectKey(projectId, kind, objectId)], o);
}

/** IDs of a kind that any sample removed: never reused (a field delete finishes asynchronously). */
export async function removedObjectIds(kind: string, o: ClientOptions = {}): Promise<Set<string>> {
  const rows = await query<Raw>('SELECT object_id FROM sample_object WHERE kind = ? AND removed_at IS NOT NULL', [kind], o);
  return new Set(rows.map((r) => String(r.object_id)));
}

// ---- sample_batch ("Simulate new work", M3-05) ---------------------------------------------------

export type BatchState = 'running' | 'done' | 'failed';

export interface SampleBatchRow {
  readonly projectId: string;
  readonly batchSeed: number;
  readonly size: number;
  readonly state: BatchState;
  readonly done: number;
  readonly errorCode: string | null;
  readonly createdAt: number;
  readonly updatedAt: number;
}

const batchId = (projectId: string, batchSeed: number): string => `${projectId}:${batchSeed}`;
const BATCH_COLUMNS = 'project_id, batch_seed, size, state, done_n, error_code, created_at, updated_at';

function toBatch(r: Raw): SampleBatchRow {
  return {
    projectId: String(r.project_id),
    batchSeed: num(r.batch_seed),
    size: num(r.size),
    state: String(r.state) as BatchState,
    done: num(r.done_n),
    errorCode: strOrNull(r.error_code),
    createdAt: num(r.created_at),
    updatedAt: num(r.updated_at),
  };
}

/** The newest batch of a sample project, or null. */
export async function latestBatch(projectId: string, o: ClientOptions = {}): Promise<SampleBatchRow | null> {
  const rows = await query<Raw>(`SELECT ${BATCH_COLUMNS} FROM sample_batch WHERE project_id = ? ORDER BY batch_seed DESC LIMIT 1`, [projectId], o);
  return rows[0] === undefined ? null : toBatch(rows[0]);
}

export async function getBatch(projectId: string, batchSeed: number, o: ClientOptions = {}): Promise<SampleBatchRow | null> {
  const rows = await query<Raw>(`SELECT ${BATCH_COLUMNS} FROM sample_batch WHERE id = ?`, [batchId(projectId, batchSeed)], o);
  return rows[0] === undefined ? null : toBatch(rows[0]);
}

/** Finished batches of a project: the next batch's seed follows them. */
export async function countDoneBatches(projectId: string, o: ClientOptions = {}): Promise<number> {
  const rows = await query<Raw>("SELECT COUNT(*) AS c FROM sample_batch WHERE project_id = ? AND state = 'done'", [projectId], o);
  return num(rows[0]?.c);
}

/** Claims a batch seed: one row per (project, seed). `false` when that batch already exists. */
export async function insertBatch(projectId: string, batchSeed: number, size: number, createdBy: string, now: number, o: ClientOptions = {}): Promise<boolean> {
  const { affectedRows } = await execute(
    "INSERT IGNORE INTO sample_batch (id, project_id, batch_seed, size, state, done_n, error_code, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, 'running', 0, NULL, ?, ?, ?)",
    [batchId(projectId, batchSeed), projectId, batchSeed, size, createdBy, now, now],
    o,
  );
  return affectedRows > 0;
}

/** Compare-and-set on a batch's state; `true` only when this call moved it. */
export async function transitionBatch(projectId: string, batchSeed: number, from: BatchState, to: BatchState, now: number, errorCode: string | null = null, o: ClientOptions = {}): Promise<boolean> {
  const { affectedRows } = await execute('UPDATE sample_batch SET state = ?, error_code = ?, updated_at = ? WHERE id = ? AND state = ?', [to, errorCode, now, batchId(projectId, batchSeed), from], o);
  return affectedRows > 0;
}

/** Progress (cases resolved) and liveness of a running batch; progress only moves forward. */
export async function batchProgress(projectId: string, batchSeed: number, done: number, now: number, o: ClientOptions = {}): Promise<void> {
  await execute("UPDATE sample_batch SET done_n = ?, updated_at = ? WHERE id = ? AND state = 'running' AND done_n <= ?", [done, now, batchId(projectId, batchSeed), done], o);
}
