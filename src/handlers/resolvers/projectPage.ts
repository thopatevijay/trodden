import { Queue } from '@forge/events';
import type { Draft } from '../../domain/draft';
import { forgeTransport, JiraError, type JiraTransport } from '../../adapters/jira/http';
import { projectWorkTypes, statusNames } from '../../adapters/jira/issueTypes';
import { isProjectAdmin, isSiteAdmin } from '../../adapters/permissions';
import { ensureMigrated, type MigrationState } from '../../adapters/sql/migrate';
import { sqlRunStore, type RunStore } from '../../adapters/sql/runs';
import { parseStatusId, type ProjectId } from '../../domain/ids';
import type { RunState } from '../../domain/run';
import type { ContextIds, ResolverRequest } from '../context';
import { notFound, type NotFound } from '../guard';
import { COLLECT_QUEUE, type DiscoveryEvent, type RunResultV2 } from '../consumers/pipeline';
import { consoleSink, logLine } from '../../adapters/log';

/**
 * Project-page resolvers (M1-03), each under 25 s. IDs come from the context (`ctx`), never the
 * payload; the payload carries only selections (`issueTypeId`, `runId`) that are checked against the
 * context project. Names are resolved now and never stored (ADR-0024).
 */

export interface PageDeps {
  readonly store: RunStore;
  /** Jira as the calling user (issue types). */
  readonly userJira: JiraTransport;
  /** Jira as the app (not used by the page today; kept for M2 readers that have no user). */
  readonly appJira: JiraTransport;
  readonly log?: (line: string) => void;
  /** Whether the user may start discovery here: project admin or Jira admin (ADR-0011 amendment). */
  readonly canStart: (projectId: ProjectId) => Promise<boolean>;
  /** Pushes `{ runId }` to the collect queue (`discovery-queue`). */
  readonly enqueue: (event: DiscoveryEvent) => Promise<void>;
  readonly migrated: () => Promise<MigrationState>;
  readonly now: () => number;
}

export function forgeDeps(): PageDeps {
  const queue = new Queue({ key: COLLECT_QUEUE });
  return {
    store: sqlRunStore(),
    userJira: forgeTransport('user'),
    appJira: forgeTransport('app'),
    canStart: async (projectId) => (await isProjectAdmin(projectId)) || isSiteAdmin(),
    enqueue: async (event) => {
      await queue.push({ body: { runId: event.runId } });
    },
    migrated: () => ensureMigrated(),
    now: Date.now,
  };
}

export type NotReady = { readonly state: 'setting_up' } | { readonly state: 'error'; readonly reason: 'setup' | 'jira' };

export async function readiness(deps: PageDeps): Promise<NotReady | null> {
  const m = await deps.migrated();
  if (m.state === 'pending') return { state: 'setting_up' };
  if (m.state === 'error') return { state: 'error', reason: 'setup' };
  return null;
}

export const field = (payload: unknown, key: string): unknown =>
  typeof payload === 'object' && payload !== null && key in payload ? (payload as Record<string, unknown>)[key] : undefined;

export interface WorkTypeRow {
  readonly id: string;
  readonly name: string;
  readonly run: { readonly runId: string; readonly state: RunState } | null;
}

export type ListWorkTypes = NotReady | { readonly state: 'ready'; readonly canStart: boolean; readonly workTypes: readonly WorkTypeRow[] };

export async function listWorkTypes(ctx: ContextIds, deps: PageDeps): Promise<ListWorkTypes | NotFound> {
  if (ctx.projectId === undefined) return notFound();
  const notReady = await readiness(deps);
  if (notReady !== null) return notReady;
  try {
    const [types, latest, canStart] = await Promise.all([projectWorkTypes(deps.userJira, ctx.projectId), deps.store.latestRuns(ctx.projectId), deps.canStart(ctx.projectId)]);
    const runs = new Map(latest.map((r) => [r.issueTypeId, { runId: r.runId, state: r.state }]));
    return { state: 'ready', canStart, workTypes: types.map((t) => ({ id: t.id, name: t.name, run: runs.get(t.id) ?? null })) };
  } catch (err: unknown) {
    if (err instanceof JiraError && err.code === 'not_found') return notFound();
    return { state: 'error', reason: 'jira' };
  }
}

export interface DraftView {
  readonly N: number;
  readonly steps: readonly { readonly key: string; readonly name: string; readonly n: number; readonly N: number }[];
  readonly edges: readonly { readonly from: string; readonly to: string; readonly cases: number }[];
}

export type GetRun = { readonly state: RunState; readonly casesN: number | null; readonly errorCode: string | null; readonly draft: DraftView | null };

/** A status name for display; an unknown ID shows as the ID (never a guess). */
function nameOf(activityId: string, names: ReadonlyMap<string, string>): string {
  const statusId = parseStatusId(activityId.replace(/^status:/, ''));
  return (statusId === null ? undefined : names.get(statusId)) ?? activityId;
}

/** The draft in a stored result: M1-03's naive results (version 1) or the pipeline's (version 2). */
function draftOf(result: RunResultV2 | { version: 1; draft: Draft }): Draft | null {
  if (result.version === 1) return result.draft;
  return result.kind === 'draft' ? result.draft : null;
}

export async function getRun(req: ResolverRequest, ctx: ContextIds, deps: PageDeps): Promise<GetRun | NotFound> {
  const runId = field(req.payload, 'runId');
  if (ctx.projectId === undefined || typeof runId !== 'string' || runId.length > 64) return notFound();
  const run = await deps.store.getRun(runId);
  if (run === null || run.projectId !== ctx.projectId) return notFound();
  if (run.state !== 'drafted') return { state: run.state, casesN: run.casesN, errorCode: run.errorCode, draft: null };
  const json = await deps.store.getResult(runId);
  if (json === null) return { state: run.state, casesN: run.casesN, errorCode: 'missing_result', draft: null };
  const draft = draftOf(JSON.parse(json) as RunResultV2 | { version: 1; draft: Draft });
  if (draft === null) return { state: run.state, casesN: run.casesN, errorCode: run.errorCode, draft: null };
  // Names are resolved now, as the viewer; on failure the IDs show (never a guess) and the code is logged.
  const names = await statusNames(deps.userJira, ctx.projectId).catch((err: unknown) => {
    (deps.log ?? consoleSink)(logLine('warn', 'status_names_failed', { code: err instanceof JiraError ? err.code : 'unknown' }));
    return new Map<string, string>();
  });
  return {
    state: run.state,
    casesN: run.casesN,
    errorCode: null,
    draft: {
      N: draft.N,
      steps: draft.steps.map((s) => ({ key: s.key, name: nameOf(s.activityId, names), n: s.support.n, N: s.support.N })),
      edges: draft.edges.map((e) => ({ from: nameOf(e.from, names), to: nameOf(e.to, names), cases: e.cases })),
    },
  };
}
