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
  latestRuns(projectId: string): Promise<{ issueTypeId: string; runId: string; state: RunState }[]>;
  /** Records an attempt at `step` (one row per run and step) and returns the attempt number, 1-based. */
  startStep(runId: string, step: string, at: number): Promise<number>;
  finishStep(runId: string, step: string, finish: StepFinish): Promise<void>;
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
  latestRuns:
    'SELECT p.issue_type_id, r.id, r.state FROM run r JOIN work_procedure p ON p.id = r.procedure_id WHERE p.project_id = ? ORDER BY r.created_at DESC LIMIT 500',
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
    async latestRuns(projectId) {
      const rows = await query<{ issue_type_id: string; id: string; state: RunState }>(SQL.latestRuns, [projectId], client);
      const seen = new Set<string>();
      return rows.flatMap((r) => {
        const type = String(r.issue_type_id);
        if (seen.has(type)) return [];
        seen.add(type);
        return [{ issueTypeId: type, runId: r.id, state: r.state }];
      });
    },
  };
}
