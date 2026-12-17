import { jiraClient, RateLimited } from '../../adapters/jira/client';
import { forgeTransport, JiraError, type JiraTransport } from '../../adapters/jira/http';
import { correlationId, emitVia, metered } from '../../adapters/jira/points';
import { PIPELINE_MAX_ISSUES, searchResolvedWindow } from '../../adapters/jira/search';
import { forgeKvs, type KeyValueStore } from '../../adapters/kvs/store';
import { getWatermark, setWatermark } from '../../adapters/kvs/watermark';
import { checkedResolutions } from '../../adapters/sql/checks';
import type { ClientOptions } from '../../adapters/sql/client';
import { ensureMigrated } from '../../adapters/sql/migrate';
import { latestForSweep, type SweepVersion } from '../../adapters/sql/twg';
import { accessSignal, type AccessSignal, type SignalPass } from '../../adapters/jira/access';
import { getTwgSignal, setTwgSignal } from '../../adapters/kvs/twg-signal';
import { relistDecision, type RelistDecision, type StoredSignal } from '../../domain/delivery/access-signal';
import { approvedProcedures, type ApprovedProcedure } from '../../adapters/sql/versions';
import { nextWatermark, sweepSince } from '../../domain/conformance/watermark';
import { parseIssueTypeId, parseProjectId, type ProjectId } from '../../domain/ids';
import { pushChecks } from '../consumers/conformance-check';
import { jsonLog } from '../consumers/pipeline';
import { fingerprint, pushPublications, resolveAudience, sameAudience } from '../consumers/twg-publish';

/**
 * The hourly reconciler (ADR-0005): one scheduled trigger running a list of sweeps. The conformance
 * sweep finds, per procedure with a current version, the issues resolved since approval that have no
 * check for that version (events can be missed), and enqueues their IDs. It reads only since the
 * version's watermark, advanced after each successful pass (ADR-0020, design response to M3-11;
 * BL-01 7723258325): an hour with nothing resolved costs one call and one point. The Teamwork Graph
 * sweep (M3-06) follows in the same run: one reconciler, not two.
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
  /** Enqueues Teamwork Graph publications; the queue body is `{ versionId }` only. */
  readonly pushPublications: (versionIds: readonly string[]) => Promise<void>;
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

/** One published or unpublishable version's signal pass: whether it re-listed, and what to store after the enqueue. */
interface SignalOutcome {
  readonly decision: RelistDecision;
  readonly changed: boolean;
  readonly store?: { readonly procedureId: string; readonly n: number; readonly sig: StoredSignal };
}

/**
 * Reads the access signal first (ADR-0034), then re-lists the audience only when the signal is missing or
 * changed, or the 24 h backstop is due. The signal is read before the re-list, so a change in between
 * leaves an older signal stored and the next pass re-lists again.
 */
async function signalPass(v: SweepVersion, projectId: ProjectId, jira: JiraTransport, pass: SignalPass, deps: ReconcilerDeps, now: number): Promise<SignalOutcome> {
  const { store = forgeKvs, log = jsonLog } = deps;
  let signal: AccessSignal;
  try {
    signal = await accessSignal(jira, projectId, pass);
  } catch (err: unknown) {
    if (err instanceof RateLimited) throw err;
    // A signal read that fails (a 403 on a site that withholds it, a bad answer) never hides a change: re-list as
    // before ADR-0034, and store nothing, so the next pass tries the signal again.
    log({ event: 'reconcile', sweep: 'teamwork-graph', procedureId: v.procedureId, outcome: 'signal_failed', code: err instanceof JiraError ? `jira_${err.code}` : 'internal' });
    return { decision: 'no_signal', changed: !sameAudience(v.status, await resolveAudience(jira, projectId)) };
  }
  const sig = fingerprint(signal.text);
  const decision = relistDecision(await getTwgSignal(v.procedureId, v.n, store), sig, now);
  if (decision === 'unchanged') return { decision, changed: false };
  const changed = !sameAudience(v.status, await resolveAudience(jira, projectId, signal.scheme));
  return { decision, changed, store: { procedureId: v.procedureId, n: v.n, sig: { sig, at: now } } };
}

/** Stores each re-listed version's signal. A failed write leaves the old record, so the next pass re-lists. */
async function storeSignals(outcomes: readonly SignalOutcome[], deps: ReconcilerDeps): Promise<number> {
  const { store = forgeKvs, log = jsonLog } = deps;
  let failed = 0;
  for (const o of outcomes) {
    if (o.store === undefined) continue;
    try {
      await setTwgSignal(o.store.procedureId, o.store.n, o.store.sig, store);
    } catch {
      failed++;
      log({ event: 'reconcile', sweep: 'teamwork-graph', procedureId: o.store.procedureId, outcome: 'signal_write_failed' });
    }
  }
  return failed;
}

/**
 * The Teamwork Graph sweep (M3-06, ADR-0025 amended, ADR-0034). For each procedure's current version: one
 * that is not published (pending, failed, not connected) is re-enqueued, which also catches a connection
 * made after approval. For a published or unpublishable one the sweep reads the cheap access signal and
 * re-lists the audience only on a change or the backstop; it re-enqueues the version only when the
 * audience differs from the published one. Messages carry only `{ versionId }`.
 */
export const twgSweep: Sweep = {
  name: 'teamwork-graph',
  async run(deps, deadline) {
    const { client = {}, now = Date.now, log = jsonLog } = deps;
    const jira = jiraClient(deps.jira);
    const versions = await latestForSweep(client);
    const due: string[] = [];
    const outcomes: SignalOutcome[] = [];
    const pass: SignalPass = {};
    let reading = true;
    for (const v of versions) {
      const s = v.status.kind;
      if (s === 'pending' || s === 'failed' || s === 'not_connected') {
        due.push(v.versionId);
        continue;
      }
      const projectId = parseProjectId(v.projectId);
      // Signal reads and re-lists read Jira: they stop at the deadline or a 429; unpublished versions are still enqueued.
      if (!reading || now() > deadline || (s !== 'done' && s !== 'unpublishable') || projectId === null) continue;
      try {
        const o = await signalPass(v, projectId, jira, pass, deps, now());
        outcomes.push(o);
        if (o.changed) due.push(v.versionId);
      } catch (err: unknown) {
        log({ event: 'reconcile', sweep: 'teamwork-graph', procedureId: v.procedureId, outcome: err instanceof RateLimited ? 'rate_limited' : 'failed' });
        if (err instanceof RateLimited) reading = false;
      }
    }
    if (due.length > 0) await deps.pushPublications(due);
    // Only after the enqueue succeeded: a throw above leaves every signal as it was.
    const signalWriteFailed = await storeSignals(outcomes, deps);
    const relisted = outcomes.filter((o) => o.decision !== 'unchanged').length;
    return { versions: versions.length, signalled: outcomes.length, skipped: outcomes.length - relisted, relisted, enqueued: due.length, signalWriteFailed, jiraCalls: jira.calls() };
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
