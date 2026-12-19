/**
 * Test-only: an in-memory `RunStore` with the same keys as the SQL schema (run_active PK procedure_id,
 * run_result PK run_id, work_procedure UNIQUE (project_id, issue_type_id)). Counts every write.
 */
import type { RunState } from '../../domain/run';
import { signalOf, stepId, type ResolvedRange, type RunRow, type RunStore, type StepFinish, type TransitionExtra } from './runs';

/** The row plus the columns the fake records for assertions (`run.collect_ms`, `mine_ms`, `label_ms`, `error_detail`). */
type FakeRun = RunRow & { startedBy: string; collectMs?: number; mineMs?: number; labelMs?: number; errorDetail?: string };

export function memoryRunStore(): RunStore & {
  writes: string[];
  runs: Map<string, FakeRun>;
  results: Map<string, string>;
  active: Map<string, string>;
  steps: Map<string, { attempts: number; startedAt: number } & Partial<StepFinish>>;
  ranges: Map<string, ResolvedRange>;
} {
  const procedures = new Map<string, { id: string; projectId: string; issueTypeId: string }>();
  const runs = new Map<string, FakeRun>();
  const results = new Map<string, string>();
  const active = new Map<string, string>();
  const steps = new Map<string, { attempts: number; startedAt: number } & Partial<StepFinish>>();
  const ranges = new Map<string, ResolvedRange>();
  const writes: string[] = [];
  const log = (w: string) => writes.splice(writes.length, 0, w);
  let seq = 0;
  return {
    writes,
    runs,
    results,
    active,
    steps,
    ranges,
    ensureProcedure(projectId, issueTypeId) {
      const k = `${projectId}/${issueTypeId}`;
      if (!procedures.has(k)) {
        procedures.set(k, { id: `proc-${++seq}`, projectId, issueTypeId });
        log('work_procedure');
      }
      return Promise.resolve((procedures.get(k) as { id: string }).id);
    },
    activeRun: (procedureId) => Promise.resolve(active.get(procedureId) ?? null),
    insertRun(run) {
      const p = [...procedures.values()].find((x) => x.id === run.procedureId);
      if (p === undefined) throw new Error('no procedure');
      runs.set(run.id, { id: run.id, procedureId: run.procedureId, projectId: p.projectId, issueTypeId: p.issueTypeId, state: 'queued', step: null, casesN: null, errorCode: null, createdAt: run.at, updatedAt: run.at, startedBy: run.startedBy });
      log('run');
      return Promise.resolve();
    },
    claimActive(procedureId, runId) {
      if (active.has(procedureId)) return Promise.resolve(false);
      active.set(procedureId, runId);
      log('run_active');
      return Promise.resolve(true);
    },
    releaseActive(procedureId, runId) {
      if (active.get(procedureId) === runId) {
        active.delete(procedureId);
        log('run_active:delete');
      }
      return Promise.resolve();
    },
    getRun: (runId) => {
      const r = runs.get(runId);
      return Promise.resolve(r === undefined ? null : { ...r });
    },
    transition(runId, from: RunState, to: RunState, at, extra: TransitionExtra = {}) {
      const r = runs.get(runId);
      if (r === undefined || r.state !== from) return Promise.resolve(false);
      runs.set(runId, {
        ...r,
        state: to,
        updatedAt: at,
        step: extra.step ?? r.step,
        casesN: extra.casesN ?? r.casesN,
        errorCode: extra.errorCode ?? r.errorCode,
        ...(extra.collectMs === undefined ? {} : { collectMs: extra.collectMs }),
        ...(extra.mineMs === undefined ? {} : { mineMs: extra.mineMs }),
        ...(extra.labelMs === undefined ? {} : { labelMs: extra.labelMs }),
        ...(extra.errorDetail === undefined ? {} : { errorDetail: extra.errorDetail }),
      });
      log(`run:${to}`);
      return Promise.resolve(true);
    },
    writeResult(runId, json) {
      if (results.has(runId)) return Promise.resolve(false);
      results.set(runId, json);
      log('run_result');
      return Promise.resolve(true);
    },
    getResult: (runId) => Promise.resolve(results.get(runId) ?? null),
    startStep(runId, step, at) {
      const prev = steps.get(stepId(runId, step));
      const attempts = (prev?.attempts ?? 0) + 1;
      steps.set(stepId(runId, step), { attempts, startedAt: at });
      log(`run_step:${step}`);
      return Promise.resolve(attempts);
    },
    finishStep(runId, step, f) {
      const prev = steps.get(stepId(runId, step));
      steps.set(stepId(runId, step), { attempts: prev?.attempts ?? 1, startedAt: prev?.startedAt ?? f.at, ...f });
      log(`run_step:${step}:finish`);
      return Promise.resolve();
    },
    stepOutcome: (runId, step) => Promise.resolve(steps.get(stepId(runId, step))?.outcome ?? null),
    writeRange(runId, range) {
      if (ranges.has(runId)) return Promise.resolve(false);
      ranges.set(runId, range);
      log('run_range');
      return Promise.resolve(true);
    },
    getRange: (runId) => Promise.resolve(ranges.get(runId) ?? null),
    latestRuns(projectId) {
      const seen = new Set<string>();
      return Promise.resolve(
        [...runs.values()]
          .filter((r) => r.projectId === projectId)
          .sort((a, b) => b.createdAt - a.createdAt)
          .flatMap((r) => (seen.has(r.issueTypeId) ? [] : (seen.add(r.issueTypeId), [{ issueTypeId: r.issueTypeId, runId: r.id, state: r.state, errorCode: r.errorCode, signal: r.errorCode === 'NOT_ENOUGH_SIGNAL' ? signalOf(results.get(r.id) ?? null) : null }]))),
      );
    },
  };
}
