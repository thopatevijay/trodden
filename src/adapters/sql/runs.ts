import { randomUUID } from 'node:crypto';
import type { RunState } from '../../domain/run';
import { execute, query, SqlError, type ClientOptions } from './client';

/**
 * Runs, the one-active-run lock, run results and procedures (ADR-0004): one statement per call,
 * guarded writes and UNIQUE keys instead of transactions.
 */

export interface RunRow {
  readonly id: string;
  readonly procedureId: string;
  readonly projectId: string;
  readonly issueTypeId: string;
  readonly state: RunState;
  /** The pipeline checkpoint: null, then `collected`, then `labelled` (ADR-0005). */
  readonly step: string | null;
  readonly casesN: number | null;
  readonly errorCode: string | null;
  readonly createdAt: number;
  readonly updatedAt: number;
}

export interface TransitionExtra {
  /** The checkpoint reached with this transition. */
  readonly step?: string;
  readonly casesN?: number;
  readonly errorCode?: string;
  readonly errorDetail?: string;
  readonly collectMs?: number;
  readonly mineMs?: number;
  readonly labelMs?: number;
}

/** One pipeline step's record (`run_step`, keyed by run and step). */
export interface StepFinish {
  readonly at: number;
  readonly outcome: string;
  readonly jiraCalls?: number;
  readonly casesN?: number;
}

/** A work type's newest run. `signal` holds a refusal's counts (home.md "Not enough signal"), else null. */
export interface LatestRun {
  readonly issueTypeId: string;
  readonly runId: string;
  readonly state: RunState;
  readonly errorCode: string | null;
  readonly signal: Signal | null;
}
export interface Signal {
  readonly cases: number;
  readonly activities: number;
}

/** The counts of a stored `not-enough-signal` result (`run_result.result_json`), or null for anything else. */
export function signalOf(json: unknown): Signal | null {
  let r: unknown = json;
  if (typeof json === 'string') {
    try {
      r = JSON.parse(json);
    } catch {
      return null;
    }
  }
  const refusal = typeof r === 'object' && r !== null && 'kind' in r && r.kind === 'not-enough-signal' && 'refusal' in r ? r.refusal : null;
  if (typeof refusal !== 'object' || refusal === null || !('cases' in refusal) || !('activities' in refusal)) return null;
  const { cases, activities } = refusal;
  return typeof cases === 'number' && typeof activities === 'number' ? { cases, activities } : null;
}

/** What resolvers and the consumer need; tests use an in-memory implementation. */
export interface RunStore {
  ensureProcedure(projectId: string, issueTypeId: string, createdBy: string, at: number): Promise<string>;
  activeRun(procedureId: string): Promise<string | null>;
  insertRun(run: { id: string; procedureId: string; startedBy: string; at: number }): Promise<void>;
  /** Claims the procedure's one active-run slot; false when another run holds it. */
  claimActive(procedureId: string, runId: string, at: number): Promise<boolean>;
  releaseActive(procedureId: string, runId: string): Promise<void>;
  getRun(runId: string): Promise<RunRow | null>;
  /** Moves `from → to` only if the run is still in `from`; false when it was not. */
  transition(runId: string, from: RunState, to: RunState, at: number, extra?: TransitionExtra): Promise<boolean>;
  /** Writes the result once (`run_result` PK is `run_id`); false when it already exists. */
  writeResult(runId: string, json: string, at: number): Promise<boolean>;
  getResult(runId: string): Promise<string | null>;
  /** The newest run per issue type in a project. */
  /** With the run's error code, so home can tell a refusal (`NOT_ENOUGH_SIGNAL`) from a failure (#51). */
  latestRuns(projectId: string): Promise<LatestRun[]>;
  /** Records an attempt at `step` (one row per run and step) and returns the attempt number, 1-based. */
  startStep(runId: string, step: string, at: number): Promise<number>;
  finishStep(runId: string, step: string, finish: StepFinish): Promise<void>;
  /** The outcome recorded for a step (`label`: `llm`, `deterministic` or `fallback:<reason>`), or null. */
  stepOutcome(runId: string, step: string): Promise<string | null>;
  /** Writes the cases' resolution-date range once (`run_range` PK `run_id`); false when it exists. */
  writeRange(runId: string, range: ResolvedRange, at: number): Promise<boolean>;
  getRange(runId: string): Promise<ResolvedRange | null>;
}

/** Earliest and latest resolution time of a run's cases, epoch ms. */
export interface ResolvedRange {
  readonly from: number;
  readonly to: number;
}

export const stepId = (runId: string, step: string): string => `${runId}:${step}`;

export const newId = (): string => randomUUID();

const num = (v: unknown): number => (typeof v === 'number' ? v : Number(v));
const numOrNull = (v: unknown): number | null => (v === null || v === undefined ? null : num(v));
const strOrNull = (v: unknown): string | null => (typeof v === 'string' ? v : typeof v === 'number' ? String(v) : null);

interface RunSqlRow {
  id: string;
  procedure_id: string;
  project_id: string;
  issue_type_id: string;
  state: RunState;
  step: unknown;
  cases_n: unknown;
  error_code: unknown;
  created_at: unknown;
  updated_at: unknown;
}

export const SQL = {
  insertProcedure:
    'INSERT INTO work_procedure (id, project_id, issue_type_id, owner_account_id, created_by, created_at) SELECT ?, ?, ?, NULL, ?, ? FROM DUAL WHERE NOT EXISTS (SELECT 1 FROM work_procedure WHERE project_id = ? AND issue_type_id = ?)',
  selectProcedure: 'SELECT id FROM work_procedure WHERE project_id = ? AND issue_type_id = ?',
  selectActive: 'SELECT run_id FROM run_active WHERE procedure_id = ?',
  insertRun: "INSERT INTO run (id, procedure_id, state, created_at, updated_at, started_by) VALUES (?, ?, 'queued', ?, ?, ?)",
  claimActive: 'INSERT IGNORE INTO run_active (procedure_id, run_id, created_at) VALUES (?, ?, ?)',
  releaseActive: 'DELETE FROM run_active WHERE procedure_id = ? AND run_id = ?',
  selectRun:
    'SELECT r.id, r.procedure_id, r.state, r.step, r.cases_n, r.error_code, r.created_at, r.updated_at, p.project_id, p.issue_type_id FROM run r JOIN work_procedure p ON p.id = r.procedure_id WHERE r.id = ?',
  transition:
    'UPDATE run SET state = ?, updated_at = ?, step = COALESCE(?, step), cases_n = COALESCE(?, cases_n), error_code = COALESCE(?, error_code), error_detail = COALESCE(?, error_detail), collect_ms = COALESCE(?, collect_ms), mine_ms = COALESCE(?, mine_ms), label_ms = COALESCE(?, label_ms) WHERE id = ? AND state = ?',
  insertResult: 'INSERT IGNORE INTO run_result (run_id, result_json, created_at) VALUES (?, ?, ?)',
  selectResult: 'SELECT result_json FROM run_result WHERE run_id = ?',
  startStep:
    'INSERT INTO run_step (id, run_id, step, attempts, started_at) VALUES (?, ?, ?, 1, ?) ON DUPLICATE KEY UPDATE attempts = attempts + 1, started_at = VALUES(started_at)',
  selectStep: 'SELECT attempts FROM run_step WHERE id = ?',
  finishStep: 'UPDATE run_step SET finished_at = ?, outcome = ?, jira_calls = COALESCE(?, jira_calls), cases_n = COALESCE(?, cases_n) WHERE id = ?',
  selectStepOutcome: 'SELECT outcome FROM run_step WHERE id = ?',
  insertRange: 'INSERT IGNORE INTO run_range (run_id, resolved_from, resolved_to, created_at) VALUES (?, ?, ?, ?)',
  selectRange: 'SELECT resolved_from, resolved_to FROM run_range WHERE run_id = ?',
  latestRuns:
    "SELECT p.issue_type_id, r.id, r.state, r.error_code, rr.result_json FROM run r JOIN work_procedure p ON p.id = r.procedure_id LEFT JOIN run_result rr ON rr.run_id = r.id AND r.error_code = 'NOT_ENOUGH_SIGNAL' WHERE p.project_id = ? ORDER BY r.created_at DESC LIMIT 500",
} as const;

/** The Forge SQL implementation. */
export function sqlRunStore(client: ClientOptions = {}): RunStore {
  return {
    async ensureProcedure(projectId, issueTypeId, createdBy, at) {
      try {
        await execute(SQL.insertProcedure, [newId(), projectId, issueTypeId, createdBy, at, projectId, issueTypeId], client);
      } catch (err: unknown) {
        // A concurrent insert lost the UNIQUE (project_id, issue_type_id) race: the row exists, read it.
        if (!(err instanceof SqlError && err.code === 'ER_DUP_ENTRY')) throw err;
      }
      const [row] = await query<{ id: string }>(SQL.selectProcedure, [projectId, issueTypeId], client);
      if (row === undefined) throw new SqlError('NOT_FOUND', SQL.selectProcedure);
      return row.id;
    },
    async activeRun(procedureId) {
      const [row] = await query<{ run_id: string }>(SQL.selectActive, [procedureId], client);
      return row?.run_id ?? null;
    },
    async insertRun(run) {
      await execute(SQL.insertRun, [run.id, run.procedureId, run.at, run.at, run.startedBy], client);
    },
    async claimActive(procedureId, runId, at) {
      return (await execute(SQL.claimActive, [procedureId, runId, at], client)).affectedRows > 0;
    },
    async releaseActive(procedureId, runId) {
      await execute(SQL.releaseActive, [procedureId, runId], client);
    },
    async getRun(runId) {
      const [r] = await query<RunSqlRow>(SQL.selectRun, [runId], client);
      if (r === undefined) return null;
      return {
        id: r.id,
        procedureId: r.procedure_id,
        projectId: String(r.project_id),
        issueTypeId: String(r.issue_type_id),
        state: r.state,
        step: strOrNull(r.step),
        casesN: numOrNull(r.cases_n),
        errorCode: strOrNull(r.error_code),
        createdAt: num(r.created_at),
        updatedAt: num(r.updated_at),
      };
    },
    async transition(runId, from, to, at, extra = {}) {
      const { affectedRows } = await execute(
        SQL.transition,
        [to, at, extra.step ?? null, extra.casesN ?? null, extra.errorCode ?? null, extra.errorDetail ?? null, extra.collectMs ?? null, extra.mineMs ?? null, extra.labelMs ?? null, runId, from],
        client,
      );
      return affectedRows > 0;
    },
    async writeResult(runId, json, at) {
      return (await execute(SQL.insertResult, [runId, json, at], client)).affectedRows > 0;
    },
    async getResult(runId) {
      const [row] = await query<{ result_json: unknown }>(SQL.selectResult, [runId], client);
      if (row === undefined) return null;
      return typeof row.result_json === 'string' ? row.result_json : JSON.stringify(row.result_json);
    },
    async startStep(runId, step, at) {
      await execute(SQL.startStep, [stepId(runId, step), runId, step, at], client);
      const [row] = await query<{ attempts: unknown }>(SQL.selectStep, [stepId(runId, step)], client);
      return row === undefined ? 1 : num(row.attempts);
    },
    async finishStep(runId, step, f) {
      await execute(SQL.finishStep, [f.at, f.outcome, f.jiraCalls ?? null, f.casesN ?? null, stepId(runId, step)], client);
    },
    async stepOutcome(runId, step) {
      const [row] = await query<{ outcome: unknown }>(SQL.selectStepOutcome, [stepId(runId, step)], client);
      return row === undefined ? null : strOrNull(row.outcome);
    },
    async writeRange(runId, range, at) {
      return (await execute(SQL.insertRange, [runId, range.from, range.to, at], client)).affectedRows > 0;
    },
    async getRange(runId) {
      const [row] = await query<{ resolved_from: unknown; resolved_to: unknown }>(SQL.selectRange, [runId], client);
      return row === undefined ? null : { from: num(row.resolved_from), to: num(row.resolved_to) };
    },
    async latestRuns(projectId) {
      const rows = await query<{ issue_type_id: string; id: string; state: RunState; error_code: string | null; result_json: unknown }>(SQL.latestRuns, [projectId], client);
      const seen = new Set<string>();
      return rows.flatMap((r) => {
        const type = String(r.issue_type_id);
        if (seen.has(type)) return [];
        seen.add(type);
        return [{ issueTypeId: type, runId: r.id, state: r.state, errorCode: r.error_code ?? null, signal: r.error_code === 'NOT_ENOUGH_SIGNAL' ? signalOf(r.result_json) : null }];
      });
    },
  };
}

// ---- Observability (M1-04, ADR-0015): the `run` row is the record of step timings, tokens and failures.

export type RunStep = 'collect' | 'mine' | 'label';

/** What one step adds to its run. Timings and cases are set; LLM calls and tokens accumulate (M2-06). */
export interface RunStepMetrics {
  readonly ms?: number;
  readonly casesN?: number;
  readonly llmCalls?: number;
  readonly tokensIn?: number;
  readonly tokensOut?: number;
  readonly errorCode?: string;
  /** Codes, statuses and ID-only paths; never user text. Capped at `ERROR_DETAIL_MAX`. */
  readonly errorDetail?: string;
}

export const ERROR_DETAIL_MAX = 500;
/** Fixed column per step: never built from input. */
const STEP_MS_COLUMN: Readonly<Record<RunStep, string>> = { collect: 'collect_ms', mine: 'mine_ms', label: 'label_ms' };
const stepSql = (step: RunStep): string =>
  `UPDATE run SET updated_at = ?, ${STEP_MS_COLUMN[step]} = COALESCE(?, ${STEP_MS_COLUMN[step]}), cases_n = COALESCE(?, cases_n), llm_calls = llm_calls + ?, tokens_in = tokens_in + ?, tokens_out = tokens_out + ?, error_code = COALESCE(?, error_code), error_detail = COALESCE(?, error_detail) WHERE id = ?`;

const whole = (v: number | undefined): number | null => (v === undefined || !Number.isFinite(v) ? null : Math.max(0, Math.round(v)));

export interface ObservabilityOptions {
  readonly client?: ClientOptions;
  readonly now?: () => number;
}

/**
 * Records one step's metrics on its run with a single UPDATE keyed by `run_id` (ADR-0004: no
 * transactions). False when the run does not exist. M2-06 calls it with `{ llmCalls, tokensIn, tokensOut }`.
 */
export async function recordRunStep(runId: string, step: RunStep, metrics: RunStepMetrics, options: ObservabilityOptions = {}): Promise<boolean> {
  const { client = {}, now = Date.now } = options;
  const params = [
    now(),
    whole(metrics.ms),
    whole(metrics.casesN),
    whole(metrics.llmCalls) ?? 0,
    whole(metrics.tokensIn) ?? 0,
    whole(metrics.tokensOut) ?? 0,
    metrics.errorCode?.slice(0, 64) ?? null,
    metrics.errorDetail?.slice(0, ERROR_DETAIL_MAX) ?? null,
    runId,
  ];
  return (await execute(stepSql(step), params, client)).affectedRows > 0;
}

export interface RecentRun {
  readonly runId: string;
  readonly projectId: string;
  readonly issueTypeId: string;
  readonly state: RunState;
  readonly createdAt: number;
  readonly updatedAt: number;
  readonly collectMs: number | null;
  readonly mineMs: number | null;
  readonly labelMs: number | null;
  readonly casesN: number | null;
  readonly llmCalls: number;
  readonly tokensIn: number;
  readonly tokensOut: number;
  readonly errorCode: string | null;
  /** The newest version approved from this run, or null (BL-01 7700893272: approved runs read "Draft"). */
  readonly approvedN: number | null;
}

export const RECENT_RUNS = 20;

export const HEALTH_SQL = {
  recentRuns: `SELECT r.id, r.state, r.created_at, r.updated_at, r.collect_ms, r.mine_ms, r.label_ms, r.cases_n, r.llm_calls, r.tokens_in, r.tokens_out, r.error_code, p.project_id, p.issue_type_id, (SELECT MAX(v.n) FROM version v WHERE v.run_id = r.id) AS approved_n FROM run r JOIN work_procedure p ON p.id = r.procedure_id ORDER BY r.created_at DESC LIMIT ${RECENT_RUNS}`,
  failuresSince: "SELECT error_code, COUNT(*) AS n FROM run WHERE state = 'failed' AND updated_at >= ? GROUP BY error_code",
  /**
   * Current versions not yet in Teamwork Graph (M3-06): pending, failed or not connected; superseded and
   * retired ones don't count. "Newest" is a NOT EXISTS in WHERE over a plain key join, not a derived MAX(n)
   * table (BL-01 7700893272) nor a correlated subquery in `JOIN … ON` (BL-01 7691606098).
   */
  pendingPublications:
    "SELECT COUNT(*) AS n FROM version v JOIN work_procedure p ON p.id = v.procedure_id WHERE NOT EXISTS (SELECT 1 FROM version w WHERE w.procedure_id = v.procedure_id AND w.n > v.n) AND (p.retired_at IS NULL OR p.retired_at < v.approved_at) AND (v.twg_status IN ('pending','failed') OR (v.twg_status = 'not_published' AND v.twg_reason = 'not_connected'))",
} as const;

interface RecentRunSqlRow {
  id: string;
  state: RunState;
  created_at: unknown;
  updated_at: unknown;
  collect_ms: unknown;
  mine_ms: unknown;
  label_ms: unknown;
  cases_n: unknown;
  llm_calls: unknown;
  tokens_in: unknown;
  tokens_out: unknown;
  error_code: unknown;
  project_id: unknown;
  issue_type_id: unknown;
  approved_n: unknown;
}

/** The newest `RECENT_RUNS` runs on the site, newest first. */
export async function recentRuns(client: ClientOptions = {}): Promise<RecentRun[]> {
  const rows = await query<RecentRunSqlRow>(HEALTH_SQL.recentRuns, [], client);
  return rows.map((r) => ({
    runId: r.id,
    projectId: String(r.project_id),
    issueTypeId: String(r.issue_type_id),
    state: r.state,
    createdAt: num(r.created_at),
    updatedAt: num(r.updated_at),
    collectMs: numOrNull(r.collect_ms),
    mineMs: numOrNull(r.mine_ms),
    labelMs: numOrNull(r.label_ms),
    casesN: numOrNull(r.cases_n),
    llmCalls: num(r.llm_calls ?? 0),
    tokensIn: num(r.tokens_in ?? 0),
    tokensOut: num(r.tokens_out ?? 0),
    errorCode: strOrNull(r.error_code),
    approvedN: numOrNull(r.approved_n),
  }));
}

/** Failed runs since `since` (epoch ms), grouped by `error_code` (null → `unknown`), most first. */
export async function failuresSince(since: number, client: ClientOptions = {}): Promise<{ code: string; count: number }[]> {
  const rows = await query<{ error_code: unknown; n: unknown }>(HEALTH_SQL.failuresSince, [since], client);
  return rows
    .map((r) => ({ code: strOrNull(r.error_code) ?? 'unknown', count: num(r.n) }))
    .sort((a, b) => b.count - a.count || (a.code < b.code ? -1 : 1));
}

/** Current versions waiting for their Teamwork Graph publication (pending, failed or not connected). */
export async function pendingPublications(client: ClientOptions = {}): Promise<number> {
  const [row] = await query<{ n: unknown }>(HEALTH_SQL.pendingPublications, [], client);
  return row === undefined ? 0 : num(row.n);
}

/** LLM calls already made for a run (`run.llm_calls`): the harness's per-run call budget (M2-06). */
export async function runLlmCalls(runId: string, client: ClientOptions = {}): Promise<number> {
  const rows = await query<{ llm_calls: unknown }>('SELECT llm_calls FROM run WHERE id = ?', [runId], client);
  return rows[0] === undefined ? 0 : num(rows[0].llm_calls ?? 0);
}

// ---- LLM wording (M2-06): `run_label`, one write-once row per run beside the write-once `run_result`.

export const LABEL_SQL = {
  insert: 'INSERT IGNORE INTO run_label (run_id, labels_json, created_at) VALUES (?, ?, ?)',
  select: 'SELECT labels_json FROM run_label WHERE run_id = ?',
} as const;

/** Writes a run's LLM wording once; false when it already exists (a redelivered label event). */
export async function writeRunLabels(runId: string, json: string, at: number, client: ClientOptions = {}): Promise<boolean> {
  return (await execute(LABEL_SQL.insert, [runId, json, at], client)).affectedRows > 0;
}

export async function readRunLabels(runId: string, client: ClientOptions = {}): Promise<string | null> {
  const rows = await query<{ labels_json: unknown }>(LABEL_SQL.select, [runId], client);
  const v = rows[0]?.labels_json;
  return v === undefined || v === null ? null : typeof v === 'string' ? v : JSON.stringify(v);
}
