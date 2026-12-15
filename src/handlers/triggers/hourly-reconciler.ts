import { jiraClient, RateLimited } from '../../adapters/jira/client';
import { forgeTransport, type JiraTransport } from '../../adapters/jira/http';
import { correlationId, emitVia, metered } from '../../adapters/jira/points';
import { PIPELINE_MAX_ISSUES, searchResolvedSince } from '../../adapters/jira/search';
import { checkedResolutions } from '../../adapters/sql/checks';
import type { ClientOptions } from '../../adapters/sql/client';
import { ensureMigrated } from '../../adapters/sql/migrate';
import { approvedProcedures, type ApprovedProcedure } from '../../adapters/sql/versions';
import { parseIssueTypeId, parseProjectId } from '../../domain/ids';
import { pushChecks } from '../consumers/conformance-check';
import { jsonLog } from '../consumers/pipeline';

/**
 * The hourly reconciler (ADR-0005): one scheduled trigger running a list of sweeps. The conformance
 * sweep finds, per procedure with a current version, the issues resolved since approval that have no
 * check for that version (events can be missed), and enqueues their IDs. M3-06 appends the Teamwork
 * Graph sweep to `SWEEPS`: one reconciler, not two.
 */

/** Stay well inside the 55 s limit of a scheduled trigger. */
export const RECONCILE_BUDGET_MS = 40_000;
/** Newest resolved issues read per procedure per hour. */
export const SWEEP_MAX_ISSUES = PIPELINE_MAX_ISSUES;

export interface ReconcilerDeps {
  /** Raw Jira transport, as the app. */
  readonly jira: JiraTransport;
  readonly client?: ClientOptions;
  /** Enqueues conformance checks; the queue body is `{ issueId }` only. */
  readonly push: (issueIds: readonly string[]) => Promise<void>;
  readonly now?: () => number;
  readonly budgetMs?: number;
  readonly log?: (line: Record<string, unknown>) => void;
}

export interface Sweep {
  readonly name: string;
  /** Returns counts for the log line. `deadline` is epoch ms: stop starting new work after it. */
  run(deps: ReconcilerDeps, deadline: number): Promise<Readonly<Record<string, number | boolean>>>;
}

/** Issue IDs of one procedure resolved since approval with no check for its current version. */
export async function uncheckedIssues(p: ApprovedProcedure, jira: JiraTransport, client: ClientOptions = {}): Promise<string[]> {
  const projectId = parseProjectId(p.projectId);
  const issueTypeId = parseIssueTypeId(p.issueTypeId);
  if (projectId === null || issueTypeId === null) return [];
  const issues = await searchResolvedSince(jira, projectId, issueTypeId, p.approvedAt, SWEEP_MAX_ISSUES);
  const checked = await checkedResolutions(p.procedureId, p.versionN, issues.map((i) => i.issueId), client);
  return [...new Set(issues.filter((i) => !checked.has(`${i.issueId}:${i.resolvedAt}`)).map((i) => i.issueId))];
}

export const conformanceSweep: Sweep = {
  name: 'conformance',
  async run(deps, deadline) {
    const { client = {}, now = Date.now, log = jsonLog } = deps;
    const jira = jiraClient(deps.jira);
    const procedures = await approvedProcedures(client);
    let swept = 0;
    let enqueued = 0;
    for (const p of procedures) {
      if (now() > deadline) break;
      try {
        const ids = await uncheckedIssues(p, jira, client);
        if (ids.length > 0) await deps.push(ids);
        enqueued += ids.length;
        swept++;
      } catch (err: unknown) {
        // A 429 ends this hour's sweep; the next hour starts again. Anything else skips one procedure.
        log({ event: 'reconcile', sweep: 'conformance', procedureId: p.procedureId, outcome: err instanceof RateLimited ? 'rate_limited' : 'failed' });
        if (err instanceof RateLimited) break;
      }
    }
    return { procedures: procedures.length, swept, enqueued, jiraCalls: jira.calls(), done: swept === procedures.length };
  },
};

/** The reconciler's sweeps, in order. */
export const SWEEPS: Sweep[] = [conformanceSweep];

export async function runReconciler(deps: ReconcilerDeps, sweeps: readonly Sweep[] = SWEEPS): Promise<void> {
  const { now = Date.now, budgetMs = RECONCILE_BUDGET_MS, log = jsonLog } = deps;
  const started = now();
  // One correlation ID per pass: every Jira call of every sweep is metered under it (M3-11).
  const runId = correlationId('rec');
  const passDeps: ReconcilerDeps = { ...deps, jira: metered(deps.jira, { flow: 'reconciler', runId, emit: emitVia(log), now }) };
  for (const sweep of sweeps) {
    try {
      const counts = await sweep.run(passDeps, started + budgetMs);
      log({ event: 'reconcile', runId, sweep: sweep.name, outcome: 'done', ...counts, ms: now() - started });
    } catch {
      log({ event: 'reconcile', runId, sweep: sweep.name, outcome: 'failed', ms: now() - started });
    }
  }
}

/** Forge scheduled trigger: `scheduledTrigger: [{ key, function: hourly-reconciler, interval: hour }]`. */
export async function handler(): Promise<void> {
  const migrated = await ensureMigrated({ waitMs: 10_000, source: 'hourly-reconciler' });
  if (migrated.state !== 'ready') return;
  await runReconciler({ jira: forgeTransport('app'), push: (ids) => pushChecks(ids) });
}
