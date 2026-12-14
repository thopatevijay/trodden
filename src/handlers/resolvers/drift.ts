import { Queue } from '@forge/events';
import { forgeTransport, type JiraTransport } from '../../adapters/jira/http';
import { statusNames } from '../../adapters/jira/issueTypes';
import { issueRefs, type IssueRef } from '../../adapters/jira/issues';
import { getDriftThreshold } from '../../adapters/kvs/settings';
import { forgeKvs } from '../../adapters/kvs/store';
import { appendAudit, type AuditDeps } from '../../adapters/sql/audit';
import { checksByVersion, openWorkflowChange, recentChecks } from '../../adapters/sql/checks';
import type { ClientOptions } from '../../adapters/sql/client';
import { ensureMigrated, PAGE_WAIT_MS, type MigrationState } from '../../adapters/sql/migrate';
import { decisionsFor, findAlert, NOTE_MAX, openAlerts, openCounts, resolveAlert, resolvedAlerts, type DeciderRole, type FoundAlert, type Resolution } from '../../adapters/sql/drift';
import { newId as newRunId, sqlRunStore, type RunStore } from '../../adapters/sql/runs';
import { findProcedure, getCurrent, type ProcedureRow, type VersionRow } from '../../adapters/sql/versions';
import { conformanceRate, effectiveVerdict, windowFor, type ConformanceRate, type DriftThreshold } from '../../domain/conformance';
import { parseIssueId, parseProcedureId, parseStatusId, type IssueId, type ProjectId } from '../../domain/ids';
import { COLLECT_QUEUE } from '../consumers/pipeline';
import { toDriftCheck } from '../consumers/drift-evaluate';
import type { ContextIds, ResolverRequest } from '../context';
import { notFound, userPermissions, type NotFound, type Permissions } from '../guard';
import { field } from './projectPage';

/**
 * Drift resolvers (M3-04, ADR-0011). IDs come from `req.context`; the payload carries only selectors
 * (`procedureId`, `alertId`) checked inside the context project, and the exception note. No access is
 * "not found". Only the procedure owner or a project admin may decide (reconfirm, exception, revise).
 *
 * - `drift.list`      `{ procedureId }` → open alerts with their cases, the conformance rate, workflow change
 * - `drift.reconfirm` `{ procedureId, alertId }` → `{ ok: true }` | `{ ok: false, error: 'CONFLICT' }`
 * - `drift.exception` `{ procedureId, alertId, note? }` (note ≤ 280, plain text, untrusted)
 * - `drift.revise`    `{ procedureId, alertId }` → `{ ok: true, runId }`: a new discovery run, IDs only
 * - `drift.badge`     → open alerts across the procedures the user can BROWSE (one bulk permission call)
 */
export interface DriftResolverDeps {
  readonly client: ClientOptions;
  readonly store: RunStore;
  readonly perms: () => Permissions;
  readonly userJira: JiraTransport;
  readonly threshold: () => Promise<DriftThreshold>;
  /** Pushes `{ runId }` to the discovery collect queue (M2-03). */
  readonly enqueue: (event: { runId: string }) => Promise<void>;
  readonly audit?: AuditDeps;
  readonly now: () => number;
  readonly newId?: () => string;
  /** Migration readiness (ADR-0023); `drift.badge` answers "no alerts" until the tables exist. Absent → ready. */
  readonly migrated?: () => Promise<MigrationState>;
}

export function forgeDriftDeps(): DriftResolverDeps {
  const queue = new Queue({ key: COLLECT_QUEUE });
  return {
    client: {},
    store: sqlRunStore(),
    perms: userPermissions,
    userJira: forgeTransport('user'),
    threshold: () => getDriftThreshold(forgeKvs),
    enqueue: async (event) => void (await queue.push({ body: { runId: event.runId } })),
    now: Date.now,
    migrated: () => ensureMigrated({ source: 'driftBadge', waitMs: PAGE_WAIT_MS }),
  };
}

export type DeviationKind = 'skipped' | 'extra' | 'order' | 'wrong_branch';

export interface DriftCase {
  readonly id: string;
  /** The issue key, or null when the viewer can't see the issue (it still counts). */
  readonly key: string | null;
}

export interface AlertView {
  readonly id: string;
  readonly deviationKey: string;
  readonly kind: DeviationKind;
  /** The step (or, for `extra`, the status) the deviation is about, named as the viewer; null if unknown. */
  readonly label: string | null;
  /** The status ID behind the step, for the "Status <id>" fallback. */
  readonly statusId: string | null;
  /** Cases in the current window with the deviation, of the window's cases. */
  readonly k: number;
  readonly windowN: number;
  readonly deviated: readonly DriftCase[];
  readonly followed: readonly DriftCase[];
  /** Cases the viewer cannot see (deleted or no Browse). */
  readonly hidden: number;
}

export interface ResolvedView {
  readonly id: string;
  readonly kind: DeviationKind;
  readonly label: string | null;
  readonly statusId: string | null;
  readonly resolution: Resolution;
  /** The decider as a role, never a person (ADR-0026). */
  readonly role: DeciderRole;
  readonly at: number;
}

export interface DriftListView {
  readonly ok: true;
  readonly procedureId: string;
  /** The current version, or null (none approved, or retired). */
  readonly versionN: number | null;
  readonly threshold: DriftThreshold;
  readonly alerts: readonly AlertView[];
  /** Decided alerts on this version (at most 20), newest first. */
  readonly resolved: readonly ResolvedView[];
  /** Conforming ÷ checked since vN, exceptions counted as conforming; null before v1. */
  readonly rate: ConformanceRate | null;
  readonly workflowChange: { readonly statuses: readonly { readonly id: string; readonly name: string | null }[]; readonly firstSeenAt: number; readonly checks: number; readonly cases: readonly DriftCase[] } | null;
  readonly canDecide: boolean;
}

export type Decision = { readonly ok: true; readonly runId?: string } | { readonly ok: false; readonly error: 'CONFLICT' } | { readonly ok: false; readonly error: 'bad_request'; readonly reason: string };

async function procedureIn(req: ResolverRequest, ctx: ContextIds, deps: DriftResolverDeps): Promise<ProcedureRow | null> {
  const id = parseProcedureId(field(req.payload, 'procedureId'));
  return id === null || ctx.projectId === undefined ? null : findProcedure(id, ctx.projectId, deps.client);
}

async function roleOf(p: ProcedureRow, ctx: ContextIds, deps: DriftResolverDeps): Promise<DeciderRole | null> {
  if (ctx.accountId !== null && p.ownerAccountId === ctx.accountId) return 'owner';
  return ctx.projectId !== undefined && (await deps.perms().isProjectAdmin(ctx.projectId)) ? 'admin' : null;
}

/** `kind:ref`, where the ref (a step key or activity ID) may itself contain colons. */
function splitKey(key: string): { kind: DeviationKind; ref: string } {
  const at = key.indexOf(':');
  return { kind: key.slice(0, at) as DeviationKind, ref: key.slice(at + 1) };
}

const statusOf = (ref: string): string | null => (ref.startsWith('status:') ? parseStatusId(ref.slice('status:'.length)) : null);

function labelFor(ref: string, v: VersionRow, names: ReadonlyMap<string, string>): string | null {
  const step = v.steps.steps.find((s) => s.key === ref);
  const statusId = statusOf(ref);
  return step?.label.owner ?? step?.label.llm ?? (statusId === null ? null : (names.get(statusId) ?? null));
}

async function refsOf(ids: readonly string[], deps: DriftResolverDeps): Promise<Map<IssueId, string>> {
  const valid = ids.map((i) => parseIssueId(i)).filter((i): i is IssueId => i !== null);
  const out = new Map<IssueId, string>();
  for (let i = 0; i < valid.length; i += 100) {
    const refs = await issueRefs(deps.userJira, valid.slice(i, i + 100)).catch(() => new Map<IssueId, IssueRef>());
    for (const [id, ref] of refs) out.set(id, ref.key);
  }
  return out;
}

export async function listDrift(req: ResolverRequest, ctx: ContextIds, deps: DriftResolverDeps): Promise<DriftListView | NotFound> {
  const p = await procedureIn(req, ctx, deps);
  if (p === null || ctx.projectId === undefined) return notFound();
  const [current, threshold, role] = await Promise.all([getCurrent(p.id, deps.client), deps.threshold(), roleOf(p, ctx, deps)]);
  const base = { ok: true as const, procedureId: p.id, threshold, canDecide: role !== null };
  if (current === null) return { ...base, versionN: null, alerts: [], resolved: [], rate: null, workflowChange: null };
  const [open, recent, all, decisions, change, decided] = await Promise.all([
    openAlerts(p.id, current.n, deps.client),
    recentChecks(p.id, current.n, deps.client),
    checksByVersion(p.id, current.n, deps.client),
    decisionsFor(p.id, current.n, deps.client),
    openWorkflowChange(p.id, current.n, deps.client),
    resolvedAlerts(p.id, current.n, deps.client),
  ]);
  const checks = recent.map(toDriftCheck);
  const windows = open.map((a) => ({ a, w: windowFor(a.deviationKey, checks, current.approvedAt, decisions, threshold.n) }));
  const ids = [...new Set([...windows.flatMap(({ w }) => w.checks.map((c) => c.issueId)), ...(change?.issueIds ?? [])])];
  const [keys, names] = await Promise.all([refsOf(ids, deps), statusNames(deps.userJira, ctx.projectId).then((m): ReadonlyMap<string, string> => m, () => new Map<string, string>())]);
  const asCase = (id: string): DriftCase => ({ id, key: keys.get(id as IssueId) ?? null });
  const alerts: AlertView[] = windows.map(({ a, w }) => {
    const { kind, ref } = splitKey(a.deviationKey);
    const deviated = w.deviated.map((c) => asCase(c.issueId));
    const followed = w.checks.filter((c) => !c.deviationKeys.includes(a.deviationKey)).map((c) => asCase(c.issueId));
    return { id: a.id, deviationKey: a.deviationKey, kind, label: labelFor(ref, current, names), statusId: statusOf(ref), k: w.deviated.length, windowN: w.checks.length, deviated, followed, hidden: [...deviated, ...followed].filter((c) => c.key === null).length };
  });
  const rate = conformanceRate(all.map((c) => effectiveVerdict(toDriftCheck(c), decisions.exceptions)));
  const workflowChange =
    change === null
      ? null
      : {
          statuses: change.unknownActivities.map((a) => statusOf(a) ?? a).map((id) => ({ id, name: names.get(id) ?? null })),
          firstSeenAt: change.firstSeenAt,
          checks: change.checks,
          cases: change.issueIds.map(asCase),
        };
  const resolved: ResolvedView[] = decided.map((r) => {
    const { kind, ref } = splitKey(r.deviationKey);
    return { id: r.id, kind, label: labelFor(ref, current, names), statusId: statusOf(ref), resolution: r.resolution, role: r.role, at: r.at };
  });
  return { ...base, versionN: current.n, alerts, resolved, rate, workflowChange };
}

/** Plain text, ≤ 280 characters, no control characters except line breaks; empty → null. */
export function parseNote(raw: unknown): { ok: true; note: string | null } | { ok: false } {
  if (raw === undefined || raw === null) return { ok: true, note: null };
  if (typeof raw !== 'string') return { ok: false };
  const note = raw.trim();
  if ([...note].length > NOTE_MAX) return { ok: false };
  for (const ch of note) {
    const c = ch.codePointAt(0) ?? 0;
    if ((c < 0x20 && c !== 0x0a) || (c >= 0x7f && c <= 0x9f) || c === 0x2028 || c === 0x2029) return { ok: false };
  }
  return { ok: true, note: note === '' ? null : note };
}

/** Starts a new discovery run for the procedure (or returns the active one): `{ runId }` only on the queue. */
async function startRevision(p: ProcedureRow, accountId: string, deps: DriftResolverDeps): Promise<string> {
  const active = await deps.store.activeRun(p.id);
  if (active !== null) return active;
  const at = deps.now();
  const runId = newRunId();
  await deps.store.insertRun({ id: runId, procedureId: p.id, startedBy: accountId, at });
  if (!(await deps.store.claimActive(p.id, runId, at))) {
    await deps.store.transition(runId, 'queued', 'failed', at, { errorCode: 'SUPERSEDED' });
    return (await deps.store.activeRun(p.id)) ?? runId;
  }
  await deps.enqueue({ runId });
  return runId;
}

async function decide(req: ResolverRequest, ctx: ContextIds, deps: DriftResolverDeps, resolution: Resolution): Promise<Decision | NotFound> {
  const p = await procedureIn(req, ctx, deps);
  const alertId = field(req.payload, 'alertId');
  if (p === null || ctx.accountId === null || typeof alertId !== 'string' || alertId.length === 0 || alertId.length > 64) return notFound();
  const role = await roleOf(p, ctx, deps);
  if (role === null) return notFound();
  const alert: FoundAlert | null = await findAlert(alertId, p.id, deps.client);
  if (alert === null) return notFound();
  if (alert.resolution !== null) return { ok: false, error: 'CONFLICT' };
  const note = resolution === 'exception' ? parseNote(field(req.payload, 'note')) : { ok: true as const, note: null };
  if (!note.ok) return { ok: false, error: 'bad_request', reason: 'bad_note' };
  const runId = resolution === 'revised' ? await startRevision(p, ctx.accountId, deps) : null;
  const write = await resolveAlert({ alert, procedureId: p.id, resolution, role, resolvedBy: ctx.accountId, note: note.note, runId, at: deps.now() }, deps.client, deps.newId);
  if (write === 'duplicate') return { ok: false, error: 'CONFLICT' };
  await appendAudit(
    { kind: 'drift_decision', idemKey: `drift_decision:${alert.id}`, actorAccountId: ctx.accountId, procedureId: p.id, versionN: alert.versionN, data: { alertId: alert.id, resolution, role, ...(runId === null ? {} : { runId }) } },
    { ...deps.client, ...deps.audit },
  );
  return runId === null ? { ok: true } : { ok: true, runId };
}

export const reconfirm = (req: ResolverRequest, ctx: ContextIds, deps: DriftResolverDeps) => decide(req, ctx, deps, 'reconfirmed');
export const exception = (req: ResolverRequest, ctx: ContextIds, deps: DriftResolverDeps) => decide(req, ctx, deps, 'exception');
export const revise = (req: ResolverRequest, ctx: ContextIds, deps: DriftResolverDeps) => decide(req, ctx, deps, 'revised');

export interface BadgeView {
  readonly ok: true;
  /** The context project, so the project page can pick its own work types' counts. */
  readonly projectId: string;
  readonly total: number;
  readonly procedures: readonly { readonly procedureId: string; readonly projectId: string; readonly issueTypeId: string; readonly versionN: number; readonly open: number }[];
}

/** Open alerts across every procedure whose project the user can browse: one bulk permission call. */
export async function badge(_req: ResolverRequest, ctx: ContextIds, deps: DriftResolverDeps): Promise<BadgeView | NotFound> {
  if (ctx.accountId === null || ctx.projectId === undefined) return notFound();
  // Before the tables exist (a fresh install, BL-01 M2-GATE: ER_NO_SUCH_TABLE) there can be no alert:
  // the badge is empty while the page itself shows "Setting up…".
  if (deps.migrated !== undefined && (await deps.migrated()).state !== 'ready') return { ok: true, projectId: ctx.projectId, total: 0, procedures: [] };
  const counts = await openCounts(deps.client);
  const projects = [...new Set(counts.map((c) => c.projectId))] as ProjectId[];
  const visible = projects.length === 0 ? new Set<ProjectId>() : await deps.perms().canBrowse(projects);
  const procedures = counts.filter((c) => visible.has(c.projectId as ProjectId));
  return { ok: true, projectId: ctx.projectId, total: procedures.reduce((n, c) => n + c.open, 0), procedures };
}
