import { Queue } from '@forge/events';
import { forgeTransport, JiraError, type JiraTransport } from '../../adapters/jira/http';
import { projectWorkTypes } from '../../adapters/jira/issueTypes';
import { isProjectAdmin, isSiteAdmin } from '../../adapters/permissions';
import { getKillSwitch } from '../../adapters/kvs/settings';
import { ensureMigrated, PAGE_WAIT_MS, type MigrationState } from '../../adapters/sql/migrate';
import { sqlRunStore, type RunStore, type Signal } from '../../adapters/sql/runs';
import { isSampleProject } from '../../adapters/sql/sample';
import { listProcedures, type ListedProcedureRow } from '../../adapters/sql/versions';
import type { ProjectId } from '../../domain/ids';
import type { RunState } from '../../domain/run';
import type { ContextIds } from '../context';
import { notFound, type NotFound } from '../guard';
import { COLLECT_QUEUE, type DiscoveryEvent } from '../consumers/pipeline';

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
  /** The project's procedures with their current version (one SQL statement); absent → none approved. */
  readonly procedures?: (projectId: ProjectId) => Promise<readonly ListedProcedureRow[]>;
  /** Whether the project is the live sample (the "Sample data" badge, home.md); absent → not the sample. */
  readonly isSample?: (projectId: ProjectId) => Promise<boolean>;
  /** The admin kill switch (M2-06), for the global banner (M4-07); absent → off. One KVS read, no Jira call. */
  readonly killSwitch?: () => Promise<boolean>;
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
    migrated: () => ensureMigrated({ source: 'projectPage', waitMs: PAGE_WAIT_MS }),
    now: Date.now,
    procedures: (projectId) => listProcedures(projectId),
    isSample: (projectId) => isSampleProject(projectId),
    killSwitch: () => getKillSwitch(),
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
  /** `errorCode` tells a refusal (`NOT_ENOUGH_SIGNAL`, neutral badge) from a failure (#51). */
  readonly run: { readonly runId: string; readonly state: RunState; readonly errorCode: string | null; readonly signal: Signal | null } | null;
  /**
   * The current approved version (same rule as getCurrent) and the run it was approved from, null when
   * the version row links no run; `current` is null only when none is approved (or it was retired).
   */
  readonly current: { readonly n: number; readonly runId: string | null } | null;
}

export type ListWorkTypes = NotReady | { readonly state: 'ready'; readonly canStart: boolean; readonly isSample: boolean; readonly killSwitch: boolean; readonly workTypes: readonly WorkTypeRow[] };

export async function listWorkTypes(ctx: ContextIds, deps: PageDeps): Promise<ListWorkTypes | NotFound> {
  if (ctx.projectId === undefined) return notFound();
  const notReady = await readiness(deps);
  if (notReady !== null) return notReady;
  try {
    const [types, latest, canStart, procs, isSample, killSwitch] = await Promise.all([
      projectWorkTypes(deps.userJira, ctx.projectId),
      deps.store.latestRuns(ctx.projectId),
      deps.canStart(ctx.projectId),
      deps.procedures?.(ctx.projectId) ?? [],
      deps.isSample?.(ctx.projectId) ?? false,
      // The banner is information only: an unreadable switch shows no banner rather than failing the page.
      deps.killSwitch?.().catch(() => false) ?? false,
    ]);
    const runs = new Map(latest.map((r) => [r.issueTypeId, { runId: r.runId, state: r.state, errorCode: r.errorCode, signal: r.signal }]));
    const currents = new Map(procs.flatMap((p) => (p.currentN !== null ? [[p.issueTypeId, { n: p.currentN, runId: p.currentRunId }] as const] : [])));
    return { state: 'ready', canStart, isSample, killSwitch, workTypes: types.map((t) => ({ id: t.id, name: t.name, run: runs.get(t.id) ?? null, current: currents.get(t.id) ?? null })) };
  } catch (err: unknown) {
    if (err instanceof JiraError && err.code === 'not_found') return notFound();
    return { state: 'error', reason: 'jira' };
  }
}
