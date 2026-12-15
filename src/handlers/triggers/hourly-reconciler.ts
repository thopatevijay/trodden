import { jiraClient, RateLimited } from '../../adapters/jira/client';
import { forgeTransport, type JiraTransport } from '../../adapters/jira/http';
import { correlationId, emitVia, metered } from '../../adapters/jira/points';
import { PIPELINE_MAX_ISSUES, searchResolvedWindow } from '../../adapters/jira/search';
import { forgeKvs, type KeyValueStore } from '../../adapters/kvs/store';
import { getWatermark, setWatermark } from '../../adapters/kvs/watermark';
import { checkedResolutions } from '../../adapters/sql/checks';
import type { ClientOptions } from '../../adapters/sql/client';
import { ensureMigrated } from '../../adapters/sql/migrate';
import { approvedProcedures, type ApprovedProcedure } from '../../adapters/sql/versions';
import { nextWatermark, sweepSince } from '../../domain/conformance/watermark';
import { parseIssueTypeId, parseProjectId } from '../../domain/ids';
import { pushChecks } from '../consumers/conformance-check';
import { jsonLog } from '../consumers/pipeline';

/**
 * The hourly reconciler (ADR-0005): one scheduled trigger running a list of sweeps. The conformance
 * sweep finds, per procedure with a current version, the issues resolved since approval that have no
 * check for that version (events can be missed), and enqueues their IDs. It reads only since the
 * version's watermark, advanced after each successful pass (ADR-0020, design response to M3-11;
 * BL-01 7723258325): an hour with nothing resolved costs one call and one point. M3-06 appends the Teamwork
 * Graph sweep to `SWEEPS`: one reconciler, not two.
 */

/** Stay well inside the 55 s limit of a scheduled trigger. */
export const RECONCILE_BUDGET_MS = 40_000;
/** Resolved issues read per procedure per hour, oldest first since the watermark. */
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
  /** Holds the per-version watermarks; defaults to Forge KVS. */
  readonly store?: KeyValueStore;
}

export interface Sweep {
  readonly name: string;
  /** Returns counts for the log line. `deadline` is epoch ms: stop starting new work after it. */
  run(deps: ReconcilerDeps, deadline: number): Promise<Readonly<Record<string, number | boolean>>>;
}

/** One procedure's pass: what to enqueue, and the watermark to store once the enqueue succeeds. */
export interface ProcedurePass {
  readonly issueIds: string[];
  readonly read: number;
  readonly watermark: number;
  readonly abandoned: number;
}

/** Issue IDs of one procedure resolved since its watermark (or approval) with no check for its current version. */
export async function uncheckedIssues(p: ApprovedProcedure, jira: JiraTransport, opts: { client?: ClientOptions; store?: KeyValueStore; now: number }): Promise<ProcedurePass | null> {
  const projectId = parseProjectId(p.projectId);
  const issueTypeId = parseIssueTypeId(p.issueTypeId);
  if (projectId === null || issueTypeId === null) return null;
  const since = sweepSince(p.approvedAt, await getWatermark(p.procedureId, p.versionN, opts.store));
  const { issues, capped } = await searchResolvedWindow(jira, { projectId, issueTypeId, since, now: opts.now, max: SWEEP_MAX_ISSUES });
  const checked = await checkedResolutions(p.procedureId, p.versionN, issues.map((i) => i.issueId), opts.client);
  const due = issues.filter((i) => !checked.has(`${i.issueId}:${i.resolvedAt}`));
  const next = nextWatermark({ startedAt: opts.now, capped, lastReadAt: issues.length === 0 ? null : Math.max(...issues.map((i) => i.resolvedAt)), unchecked: due.map((i) => i.resolvedAt) });
  return { issueIds: [...new Set(due.map((i) => i.issueId))], read: issues.length, watermark: next.at, abandoned: next.abandoned };
}

/** Sweeps one procedure: enqueue, then advance its watermark (only after the enqueue succeeded). */
async function sweepOne(p: ApprovedProcedure, jira: JiraTransport, deps: ReconcilerDeps, now: number): Promise<{ enqueued: number; abandoned: number }> {
  const { client = {}, store = forgeKvs } = deps;
  const pass = await uncheckedIssues(p, jira, { client, store, now });
  if (pass === null) return { enqueued: 0, abandoned: 0 };
  if (pass.issueIds.length > 0) await deps.push(pass.issueIds);
  await setWatermark(p.procedureId, p.versionN, pass.watermark, store);
  return { enqueued: pass.issueIds.length, abandoned: pass.abandoned };
}

export const conformanceSweep: Sweep = {
  name: 'conformance',
  async run(deps, deadline) {
    const { client = {}, now = Date.now, log = jsonLog } = deps;
    const jira = jiraClient(deps.jira);
    const procedures = await approvedProcedures(client);
    let swept = 0;
    let enqueued = 0;
    let abandoned = 0;
    for (const p of procedures) {
      if (now() > deadline) break;
      try {
        const r = await sweepOne(p, jira, deps, now());
        enqueued += r.enqueued;
        abandoned += r.abandoned;
        swept++;
      } catch (err: unknown) {
        // A 429 ends this hour's sweep; the next hour starts again. Anything else skips one procedure.
        // Either way the watermark stays put, so the next pass reads the whole gap.
        log({ event: 'reconcile', sweep: 'conformance', procedureId: p.procedureId, outcome: err instanceof RateLimited ? 'rate_limited' : 'failed' });
        if (err instanceof RateLimited) break;
      }
    }
    return { procedures: procedures.length, swept, enqueued, abandoned, jiraCalls: jira.calls(), done: swept === procedures.length };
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
