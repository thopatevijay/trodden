import { jiraClient, RateLimited } from '../../adapters/jira/client';
import { forgeTransport, type JiraTransport } from '../../adapters/jira/http';
import { correlationId, emitVia, metered } from '../../adapters/jira/points';
import { PIPELINE_MAX_ISSUES, searchResolvedSince } from '../../adapters/jira/search';
import { checkedResolutions } from '../../adapters/sql/checks';
import type { ClientOptions } from '../../adapters/sql/client';
import { ensureMigrated } from '../../adapters/sql/migrate';
import { latestForSweep } from '../../adapters/sql/twg';
import { approvedProcedures, type ApprovedProcedure } from '../../adapters/sql/versions';
import { parseIssueTypeId, parseProjectId } from '../../domain/ids';
import { pushChecks } from '../consumers/conformance-check';
import { jsonLog } from '../consumers/pipeline';
import { pushPublications, resolveAudience, sameAudience } from '../consumers/twg-publish';

/**
 * The hourly reconciler (ADR-0005): one scheduled trigger running a list of sweeps. The conformance
 * sweep finds, per procedure with a current version, the issues resolved since approval that have no
 * check for that version (events can be missed), and enqueues their IDs. The Teamwork Graph sweep
 * (M3-06) follows in the same run: one reconciler, not two.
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
  /** Enqueues Teamwork Graph publications; the queue body is `{ versionId }` only. */
  readonly pushPublications: (versionIds: readonly string[]) => Promise<void>;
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

/**
 * The Teamwork Graph sweep (M3-06, ADR-0025 amended). For each procedure's current version: one that
 * is not published (pending, failed, not connected) is re-enqueued, which also catches a connection
 * made after approval. A published or unpublishable one is re-enqueued only when its audience changed
 * (the users holding BROWSE, re-listed as the app, or the grants): the owner's "re-list and
 * republish". Messages carry only `{ versionId }`.
 */
export const twgSweep: Sweep = {
  name: 'teamwork-graph',
  async run(deps, deadline) {
    const { client = {}, now = Date.now, log = jsonLog } = deps;
    const jira = jiraClient(deps.jira);
    const versions = await latestForSweep(client);
    const due: string[] = [];
    let relisted = 0;
    let relist = true;
    for (const v of versions) {
      const s = v.status.kind;
      if (s === 'pending' || s === 'failed' || s === 'not_connected') {
        due.push(v.versionId);
        continue;
      }
      const projectId = parseProjectId(v.projectId);
      // Re-listing reads Jira: it stops at the deadline or a 429; unpublished versions are still enqueued.
      if (!relist || now() > deadline || (s !== 'done' && s !== 'unpublishable') || projectId === null) continue;
      try {
        if (!sameAudience(v.status, await resolveAudience(jira, projectId))) due.push(v.versionId);
        relisted++;
      } catch (err: unknown) {
        log({ event: 'reconcile', sweep: 'teamwork-graph', procedureId: v.procedureId, outcome: err instanceof RateLimited ? 'rate_limited' : 'failed' });
        if (err instanceof RateLimited) relist = false;
      }
    }
    if (due.length > 0) await deps.pushPublications(due);
    return { versions: versions.length, relisted, enqueued: due.length, jiraCalls: jira.calls() };
  },
};

/** The reconciler's sweeps, in order. */
export const SWEEPS: Sweep[] = [conformanceSweep, twgSweep];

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
  await runReconciler({ jira: forgeTransport('app'), push: (ids) => pushChecks(ids), pushPublications: (ids) => pushPublications(ids) });
}
