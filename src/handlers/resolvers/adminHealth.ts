import { appConsoleUrl, CONSOLE_BASE } from '../../adapters/app';
import { consoleSink, logLine, type LogSink } from '../../adapters/log';
import { forgeTransport, JiraError } from '../../adapters/jira/http';
import { projectWorkTypes } from '../../adapters/jira/issueTypes';
import { counterAsKvs, DEFAULT_DAILY_TOKEN_CAP, forgeCounterStore, getDailyTokenCap } from '../../adapters/kvs/settings';
import { dailyTokens, forgeKvs, utcDay, type DailyTokens, type KeyValueStore } from '../../adapters/kvs/store';
import { canBrowse } from '../../adapters/permissions';
import { ensureMigrated, type MigrationState } from '../../adapters/sql/migrate';
import { failuresSince, pendingPublications, recentRuns, type RecentRun } from '../../adapters/sql/runs';
import { parseProjectId, type ProjectId } from '../../domain/ids';
import type { RunState } from '../../domain/run';

/**
 * The admin health panel (M1-04, ADR-0015): recent runs, failures in the last 24 h by code, today's
 * LLM use and pending Teamwork Graph publications. Guarded `site_admin` in the resolver map, so a
 * non-admin gets `not_found`. Work-type names are resolved now, as the viewer, and never stored
 * (ADR-0024); a project the viewer cannot browse shows the IDs.
 */

export const FAILURE_WINDOW_MS = 24 * 60 * 60 * 1000;
/** Forge LLM, Claude Haiku 5.5 (docs/evidence/llm-cost.md, M0-06): USD per token. */
export const USD_PER_INPUT_TOKEN = 0.5 / 1_000_000;
export const USD_PER_OUTPUT_TOKEN = 2.5 / 1_000_000;

export interface HealthRun {
  readonly runId: string;
  readonly projectId: string;
  readonly workType: { readonly id: string; readonly name: string | null };
  readonly state: RunState;
  readonly createdAt: number;
  readonly collectMs: number | null;
  readonly mineMs: number | null;
  readonly labelMs: number | null;
  readonly casesN: number | null;
  readonly tokens: number;
  readonly errorCode: string | null;
  /** The newest version approved from this run, or null: the badge reads "Approved vN", not "Draft". */
  readonly approvedN: number | null;
}

export type AdminHealth =
  | { readonly state: 'setting_up' }
  | { readonly state: 'error'; readonly reason: 'setup' }
  | {
      readonly state: 'ready';
      readonly runs: readonly HealthRun[];
      readonly failures: { readonly since: number; readonly total: number; readonly byCode: readonly { code: string; count: number }[] };
      readonly spend: { readonly day: string; readonly tokensIn: number; readonly tokensOut: number; readonly calls: number; readonly costUsd: number; readonly cap: number } | null;
      readonly pending: number;
      readonly consoleUrl: string;
    };

export interface HealthDeps {
  readonly migrated: () => Promise<MigrationState>;
  readonly recentRuns: () => Promise<RecentRun[]>;
  readonly failuresSince: (since: number) => Promise<{ code: string; count: number }[]>;
  readonly pendingPublications: () => Promise<number>;
  readonly kvs: KeyValueStore;
  /** The per-install daily token cap (M2-06); 400k when unset. */
  readonly dailyCap?: () => Promise<number>;
  /** As the viewer: the projects they may browse, then a project's work types. */
  readonly canBrowse: (ids: readonly ProjectId[]) => Promise<Set<ProjectId>>;
  readonly workTypes: (projectId: ProjectId) => Promise<{ id: string; name: string }[]>;
  readonly now: () => number;
  /** The running app's developer console, from its ARI (the listing copy has its own app ID, M4-05). */
  readonly consoleUrl?: () => string | null;
  readonly log?: LogSink;
}

export function forgeHealthDeps(): HealthDeps {
  const userJira = forgeTransport('user');
  return {
    migrated: () => ensureMigrated({ source: 'adminHealth' }),
    recentRuns: () => recentRuns(),
    failuresSince: (since) => failuresSince(since),
    pendingPublications: () => pendingPublications(),
    // The daily counter lives in the `llm-tokens` entity (M2-06: conditional KVS transactions).
    kvs: counterAsKvs(forgeCounterStore),
    dailyCap: () => getDailyTokenCap(forgeKvs),
    canBrowse: (ids) => canBrowse(ids),
    workTypes: (projectId) => projectWorkTypes(userJira, projectId),
    now: Date.now,
    consoleUrl: appConsoleUrl,
  };
}

/** Work-type names per run, as the viewer: one bulk BROWSE check, then one read per browsable project. */
async function workTypeNames(runs: readonly RecentRun[], deps: HealthDeps): Promise<Map<string, string>> {
  const ids = [...new Set(runs.map((r) => parseProjectId(r.projectId)).filter((id): id is ProjectId => id !== null))];
  if (ids.length === 0) return new Map();
  const visible = await deps.canBrowse(ids);
  const names = new Map<string, string>();
  await Promise.all(
    [...visible].map(async (projectId) => {
      try {
        for (const wt of await deps.workTypes(projectId)) names.set(`${projectId}/${wt.id}`, wt.name);
      } catch (err: unknown) {
        (deps.log ?? consoleSink)(logLine('warn', 'work_type_names_failed', { code: err instanceof JiraError ? err.code : 'unknown' }));
      }
    }),
  );
  return names;
}

const spendOf = (day: string, t: DailyTokens | null, cap: number) =>
  t === null ? null : { day, ...t, costUsd: t.tokensIn * USD_PER_INPUT_TOKEN + t.tokensOut * USD_PER_OUTPUT_TOKEN, cap };

export async function adminHealth(deps: HealthDeps): Promise<AdminHealth> {
  const m = await deps.migrated();
  if (m.state === 'pending') return { state: 'setting_up' };
  if (m.state === 'error') return { state: 'error', reason: 'setup' };
  const now = deps.now();
  const since = now - FAILURE_WINDOW_MS;
  const [runs, byCode, pending, tokens] = await Promise.all([deps.recentRuns(), deps.failuresSince(since), deps.pendingPublications(), dailyTokens(now, deps.kvs)]);
  const cap = deps.dailyCap === undefined ? DEFAULT_DAILY_TOKEN_CAP : await deps.dailyCap();
  const names = await workTypeNames(runs, deps);
  return {
    state: 'ready',
    runs: runs.map((r) => ({
      runId: r.runId,
      projectId: r.projectId,
      workType: { id: r.issueTypeId, name: names.get(`${r.projectId}/${r.issueTypeId}`) ?? null },
      state: r.state,
      createdAt: r.createdAt,
      collectMs: r.collectMs,
      mineMs: r.mineMs,
      labelMs: r.labelMs,
      casesN: r.casesN,
      tokens: r.tokensIn + r.tokensOut,
      errorCode: r.errorCode,
      approvedN: r.approvedN,
    })),
    failures: { since, total: byCode.reduce((n, f) => n + f.count, 0), byCode },
    spend: spendOf(utcDay(now), tokens, cap),
    pending,
    consoleUrl: deps.consoleUrl?.() ?? CONSOLE_BASE,
  };
}
