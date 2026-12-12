import { projectWorkTypes } from '../../adapters/jira/issueTypes';
import { newId } from '../../adapters/sql/runs';
import { parseIssueTypeId } from '../../domain/ids';
import type { RunState } from '../../domain/run';
import type { ContextIds, ResolverRequest } from '../context';
import { notFound, type NotFound } from '../guard';
import { field, readiness, type NotReady, type PageDeps } from './projectPage';

/**
 * Discovery resolvers (M2-03), each under 25 s. The project comes from `req.context` (via `ctx`),
 * never the payload; the payload carries only the work-type selection or the run ID, both checked
 * against the context project (ADR-0011).
 *
 * - `discovery.start`  payload `{ issueTypeId }` → `{ state: 'started', runId, existing }`
 * - `discovery.status` payload `{ runId }`       → `{ state, step, casesN, errorCode }`
 */

export type StartResult = NotReady | { readonly state: 'started'; readonly runId: string; readonly existing: boolean };

/**
 * `discovery_starter` only (guard): validates the selection against the project's work types, creates
 * the procedure if absent, claims the one active run (`run_active` PK `procedure_id`; a lost race or
 * an existing run returns that run's ID) and pushes `{ runId }` once.
 */
export async function start(req: ResolverRequest, ctx: ContextIds, deps: PageDeps): Promise<StartResult | NotFound> {
  if (ctx.projectId === undefined || ctx.accountId === null) return notFound();
  const issueTypeId = parseIssueTypeId(field(req.payload, 'issueTypeId'));
  if (issueTypeId === null) return notFound();
  const notReady = await readiness(deps);
  if (notReady !== null) return notReady;
  const types = await projectWorkTypes(deps.userJira, ctx.projectId);
  if (!types.some((t) => t.id === issueTypeId)) return notFound();
  const at = deps.now();
  const procedureId = await deps.store.ensureProcedure(ctx.projectId, issueTypeId, ctx.accountId, at);
  const active = await deps.store.activeRun(procedureId);
  if (active !== null) return { state: 'started', runId: active, existing: true };
  const runId = newId();
  await deps.store.insertRun({ id: runId, procedureId, startedBy: ctx.accountId, at });
  if (!(await deps.store.claimActive(procedureId, runId, at))) {
    // Another start won the lock (a double click): retire this run and return the winner's.
    await deps.store.transition(runId, 'queued', 'failed', at, { errorCode: 'SUPERSEDED' });
    const winner = await deps.store.activeRun(procedureId);
    return winner === null ? notFound() : { state: 'started', runId: winner, existing: true };
  }
  await deps.enqueue({ runId });
  return { state: 'started', runId, existing: false };
}

export interface StatusResult {
  readonly state: RunState;
  /** Pipeline checkpoint: null, `collected` or `labelled`. */
  readonly step: string | null;
  readonly casesN: number | null;
  readonly errorCode: string | null;
}

/** BROWSE only (guard). A run of another project, or no run, is "not found". The UI polls every 2 s. */
export async function status(req: ResolverRequest, ctx: ContextIds, deps: PageDeps): Promise<StatusResult | NotFound> {
  const runId = field(req.payload, 'runId');
  if (ctx.projectId === undefined || typeof runId !== 'string' || runId.length > 64) return notFound();
  const run = await deps.store.getRun(runId);
  if (run === null || run.projectId !== ctx.projectId) return notFound();
  return { state: run.state, step: run.step, casesN: run.casesN, errorCode: run.errorCode };
}
