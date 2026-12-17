import { mcpServerUrl } from '../../adapters/app';
import { forgeAdminTransport, type AdminTransport } from '../../adapters/jira/admin';
import { EMPTY_FIELD_META, fieldMeta, fieldNames, optionName } from '../../adapters/jira/fields';
import { forgeTransport, type JiraTransport } from '../../adapters/jira/http';
import { statusNames } from '../../adapters/jira/issueTypes';
import { writeProcedureTypes } from '../../adapters/jira/properties';
import { searchAssignable } from '../../adapters/jira/userSearch';
import { lookupNames } from '../../adapters/jira/users';
import { forgeKvs, getProcedureSettings } from '../../adapters/kvs/store';
import { consoleSink, log, type LogSink } from '../../adapters/log';
import { appendAudit, type AuditDeps } from '../../adapters/sql/audit';
import { isSampleProject } from '../../adapters/sql/sample';
import type { ClientOptions } from '../../adapters/sql/client';
import { readRunLabels, sqlRunStore, type RunStore } from '../../adapters/sql/runs';
import { latestVersionRef, markPending } from '../../adapters/sql/twg';
import { latestSuggestionDecisions, readRunSuggestions } from '../../adapters/sql/suggestions';
import { approveVersion, clearRetirement, findProcedure, getCurrent, listVersions, maxVersion, retireProcedure, setOwner, STALE_DRAFT, typesWithCurrentVersion, type ProcedureRow, type VersionRow } from '../../adapters/sql/versions';
import { approvalKey, minuteBucket, ownerKey, retireKey } from '../../domain/audit';
import type { Draft } from '../../domain/draft';
import { withLlmWording } from '../../domain/labelling/apply';
import { parseAccountId, parseIssueTypeId, parseProcedureId, parseStatusId, type ActivityId, type FieldId, type ProcedureId, type ProjectId } from '../../domain/ids';
import { END, START } from '../../domain/mining/types';
import { acceptedActivities, diffAccepted, type AcceptedActivity, type AcceptedChange } from '../../domain/procedure/accepted';
import { diff, type DiffRow, type StepSide } from '../../domain/procedure/diff';
import { buildVersionSteps, parseEdits, type EditError, type VersionSteps } from '../../domain/procedure/version';
import { viewOf, type TwgView } from '../../domain/delivery/status';
import { displayActor, type ActorDisplay, type DisplaySettings } from '../../domain/privacy/display';
import { orderSteps, skillMdFileName, toSkillMd, versionStepModels, type StepNames, type VersionStepModel } from '../../domain/render/procedure';
import { isCompound, toPlain, type OptionNames } from '../../domain/rules/condition';
import { forgeActionDeps, resolveType, servedProcedure, type ActionDeps } from '../action/get-approved-procedure';
import type { MiningAggregates, RunResultV2 } from '../consumers/pipeline';
import { pushPublications } from '../consumers/twg-publish';
import type { ContextIds, ResolverRequest } from '../context';
import { notFound, userPermissions, type NotFound, type Permissions } from '../guard';
import { storedLabels } from './draft';
import { field } from './projectPage';

/**
 * Approval and versioning (M2-08, ADR-0004, ADR-0011, ADR-0013). IDs come from the context; the
 * payload carries only selectors (`runId`, `procedureId`) checked inside the context project, the
 * base version, the owner's edits and a chosen account ID. Only a project admin assigns owners; only
 * the owner or a project admin approves or retires. No access answers "not found" (forbidden ===
 * missing), and never names the owner.
 */

export interface ProcedureDeps {
  readonly client: ClientOptions;
  readonly store: RunStore;
  readonly perms: () => Permissions;
  /** Jira as the calling user: names, and the owner picker's user search. */
  readonly userJira: JiraTransport;
  readonly settings: (procedureId: string) => Promise<DisplaySettings>;
  /** Display names as the user; called only when "Show names" is on. */
  readonly names: (accountIds: readonly string[]) => Promise<Map<string, string>>;
  readonly audit?: AuditDeps;
  /** Jira as the app: the issue panel's display-condition property (M2-12). Absent → not written. */
  readonly propertyJira?: AdminTransport;
  readonly log?: LogSink;
  readonly now: () => number;
  readonly newId?: () => string;
  /** This app's rovo:mcp server URL (M2-11); absent or null → the MCP panel says it is unavailable. */
  readonly mcpUrl?: () => string | null;
  /** Enqueues Teamwork Graph publications, `{ versionId }` only (M3-06). Absent → not enqueued. */
  readonly publish?: (versionIds: readonly string[]) => Promise<void>;
  /** Whether a project is the sample workspace (the approved view's "Sample data" badge). Absent → false. */
  readonly isSample?: (projectId: ProjectId) => Promise<boolean>;
}

export function forgeProcedureDeps(): ProcedureDeps {
  return {
    client: {},
    store: sqlRunStore(),
    perms: userPermissions,
    userJira: forgeTransport('user'),
    settings: (id) => getProcedureSettings(id as ProcedureId, forgeKvs),
    names: (ids) => lookupNames(ids),
    propertyJira: forgeAdminTransport('app'),
    now: Date.now,
    mcpUrl: mcpServerUrl,
    publish: (ids) => pushPublications(ids),
    isSample: (projectId) => isSampleProject(projectId),
  };
}

interface Roles {
  readonly isOwner: boolean;
  readonly isAdmin: boolean;
}

async function rolesOf(p: ProcedureRow, ctx: ContextIds, deps: ProcedureDeps): Promise<Roles> {
  const isOwner = ctx.accountId !== null && p.ownerAccountId === ctx.accountId;
  const isAdmin = ctx.projectId !== undefined && (await deps.perms().isProjectAdmin(ctx.projectId));
  return { isOwner, isAdmin };
}

/** The procedure named by `procedureId`, inside the context project. */
async function byProcedureId(req: ResolverRequest, ctx: ContextIds, deps: ProcedureDeps): Promise<ProcedureRow | null> {
  const id = parseProcedureId(field(req.payload, 'procedureId'));
  return id === null || ctx.projectId === undefined ? null : findProcedure(id, ctx.projectId, deps.client);
}

/** Every activity the run observed, filtered ones included: the version's replay set (M3-03, ADR-0029). */
function observedActivities(m: MiningAggregates): ActivityId[] {
  const nodes = [...m.variants.flatMap((v) => v.trace), ...m.filteredEdges.flatMap((e) => [e.from, e.to])];
  return [...new Set(nodes.filter((n): n is ActivityId => n !== START && n !== END))];
}

/** The run named by `runId`, its procedure, and its stored draft, inside the context project. */
async function byRun(req: ResolverRequest, ctx: ContextIds, deps: ProcedureDeps) {
  const runId = field(req.payload, 'runId');
  if (ctx.projectId === undefined || typeof runId !== 'string' || runId.length === 0 || runId.length > 64) return null;
  const run = await deps.store.getRun(runId);
  if (run === null || run.projectId !== ctx.projectId) return null;
  const procedure = await findProcedure(run.procedureId as ProcedureId, ctx.projectId, deps.client);
  const json = run.state === 'drafted' ? await deps.store.getResult(runId) : null;
  const stored = json === null ? null : (JSON.parse(json) as RunResultV2 | { version: 1; draft: Draft });
  const draft = stored === null ? null : stored.version === 1 ? stored.draft : stored.kind === 'draft' ? stored.draft : null;
  const mining = stored !== null && stored.version === 2 && stored.kind === 'draft' ? stored.mining : null;
  const exceptions = mining === null ? 0 : mining.reworkLoops.length;
  return procedure === null ? null : { run, procedure, draft, exceptions, observed: mining === null ? [] : observedActivities(mining) };
}

async function actorOf(accountId: string, role: 'owner' | 'admin', p: ProcedureRow, ctx: ContextIds, deps: ProcedureDeps): Promise<ActorDisplay> {
  const settings = await deps.settings(p.id);
  const name = settings.showNames ? ((await deps.names([accountId]).catch(() => new Map<string, string>())).get(accountId) ?? null) : null;
  return displayActor({ accountId, role, name }, settings, ctx.accountId);
}

// ---------------------------------------------------------------------------------------------------
// procedure.get

export interface ProcedureView {
  readonly procedureId: string;
  /** The current max(n): the base a new approval must name. */
  readonly baseN: number;
  readonly current: number | null;
  /** The run the current version was approved from: that run's page is the approved, read-only view. */
  readonly currentRunId: string | null;
  /** Who approved the current version (a role, or a name with "Show names"), and from how many cases. */
  readonly currentApproval: { readonly approver: ActorDisplay; readonly fromCases: number } | null;
  readonly retired: boolean;
  readonly owner: ActorDisplay | null;
  readonly viewer: { readonly canApprove: boolean; readonly canAssign: boolean; readonly role: 'owner' | 'admin' | 'user' };
  /** `https://mcp.atlassian.com/forge/<appId>` for the "Use with MCP clients" panel (M2-11), or null. */
  readonly mcpUrl: string | null;
  /** The current version's owner-accepted comment activities (ADR-0032); empty when none. No quote. */
  readonly currentAccepted: readonly AcceptedView[];
  /**
   * The current version as the approved page renders it (M4-09): built from the stored version by the
   * renderer every agent surface uses, never from the run. Null when there is no current version.
   */
  readonly version: VersionPage | null;
  /** The procedure's project is the sample workspace: no durations or dates on its pages (ADR-0021). */
  readonly isSample: boolean;
}

/** A version step as the page shows it: the shared step model; accepted activities carry no quote. */
export type VersionPageStep = Omit<VersionStepModel, 'alsoDone'> & { readonly alsoDone?: readonly { readonly label: string; readonly cases: number }[] };

export interface VersionPage {
  readonly n: number;
  /** The run the version was approved from: its evidence popovers read this run. */
  readonly runId: string | null;
  readonly fromCases: number;
  /** In the order agents follow (`orderSteps`); `spine` numbers the spine, branch steps have null. */
  readonly steps: readonly VersionPageStep[];
}

/** The step names for the page from the version reads' names (statuses, fields, options, teams). */
function stepNames(s: VersionSteps, names: Names): StepNames {
  const statuses = Object.fromEntries(s.steps.map((x) => [x.activityId as string, names.status(x.activityId)] as const).filter(([id, name]) => name !== id));
  const teams = Object.fromEntries(s.steps.flatMap((x) => (x.team === null ? [] : [[x.team, names.team(x.team) ?? x.team] as const])));
  return { statuses, fields: names.fields, options: names.options, teams };
}

/** The page's model of a stored version: the shared step model, quotes left out (ADR-0032). */
export function versionPage(v: VersionRow, names: Names): VersionPage {
  const steps = versionStepModels(v.steps, stepNames(v.steps, names)).map(({ alsoDone, ...step }): VersionPageStep => (alsoDone === undefined ? step : { ...step, alsoDone: alsoDone.map((a) => ({ label: a.label, cases: a.cases })) }));
  return { n: v.n, runId: v.runId, fromCases: v.fromCases, steps };
}

/** An accepted comment activity as the pages show it (ADR-0032): never a counted step, no quote. */
export interface AcceptedView {
  readonly afterStepKey: string;
  readonly label: string;
  /** Distinct cases the quote came from: "accepted from comments, N cases". */
  readonly cases: number;
  /** The anchor step's display label (owner, else LLM wording); null → the page names it from the Jira status. */
  readonly step: string | null;
}

/** An accepted activity added or removed between two versions; `step` is the anchor's Jira name, resolved now. */
export interface AcceptedChangeView extends AcceptedView {
  readonly kind: AcceptedChange['kind'];
  /** Always named: the display label, else the Jira name resolved now. */
  readonly step: string;
}

/** The anchor's display label in a version, the same one its step shows: owner, else LLM wording. */
const anchorLabel = (s: VersionSteps, key: string): string | null => {
  const step = s.steps.find((x) => x.key === key);
  return step === undefined ? null : (step.label.owner ?? step.label.llm);
};

export const acceptedViews = (s: VersionSteps): AcceptedView[] => (s.accepted ?? []).map((a) => ({ afterStepKey: a.afterStepKey, label: a.label, cases: a.cases, step: anchorLabel(s, a.afterStepKey) }));

function acceptedChangeViews(a: VersionSteps, b: VersionSteps, status: (activityId: string) => string): AcceptedChangeView[] {
  return diffAccepted(a.accepted, b.accepted).map((c) => {
    const step = anchorLabel(c.kind === 'added' ? b : a, c.afterStepKey) ?? status(c.afterStepKey);
    return { kind: c.kind, afterStepKey: c.afterStepKey, label: c.label, cases: c.cases, step };
  });
}

export async function getProcedure(req: ResolverRequest, ctx: ContextIds, deps: ProcedureDeps): Promise<ProcedureView | NotFound> {
  const found = await byRun(req, ctx, deps);
  if (found === null) return notFound();
  const p = found.procedure;
  const [roles, baseN, current, isSample] = await Promise.all([rolesOf(p, ctx, deps), maxVersion(p.id, deps.client), getCurrent(p.id, deps.client), deps.isSample?.(p.projectId as ProjectId).catch(() => false) ?? Promise.resolve(false)]);
  const owner = p.ownerAccountId === null ? null : await actorOf(p.ownerAccountId, 'owner', p, ctx, deps);
  const currentApproval = current === null ? null : { approver: await actorOf(current.approvedBy, current.approvedBy === p.ownerAccountId ? 'owner' : 'admin', p, ctx, deps), fromCases: current.fromCases };
  const role = roles.isOwner ? 'owner' : roles.isAdmin ? 'admin' : 'user';
  // The version row read above is the source of truth; the names are the reads the served render does.
  const version = current === null ? null : versionPage(current, await nameMaps([current.steps], p, deps));
  return { procedureId: p.id, baseN, current: current?.n ?? null, currentRunId: current?.runId ?? null, currentApproval, retired: baseN > 0 && current === null, owner, viewer: { canApprove: roles.isOwner || roles.isAdmin, canAssign: roles.isAdmin, role }, mcpUrl: deps.mcpUrl?.() ?? null, currentAccepted: current === null ? [] : acceptedViews(current.steps), version, isSample };
}

// ---------------------------------------------------------------------------------------------------
// procedure.preview and procedure.approve

export type BadRequest = { readonly ok: false; readonly error: 'bad_request'; readonly reason: EditError | 'bad_base' };

export interface PreviewStep {
  readonly key: string;
  readonly label: string;
  readonly number: number | null;
  readonly n: number;
  readonly N: number;
}

/** The version's steps as the page shows them: spine numbered, branch steps after their decision step with the branch's support. */
export function pathSteps(s: VersionSteps, nameOf: (activityId: string) => string): PreviewStep[] {
  return orderSteps(s).map((o) => ({ key: o.step.key, label: o.step.label.owner ?? o.step.label.llm ?? nameOf(o.step.activityId), number: o.spine, n: o.n, N: o.N }));
}

export interface ApprovePreview {
  readonly ok: true;
  readonly next: number;
  readonly baseN: number;
  readonly N: number;
  readonly counts: { readonly steps: number; readonly splits: number; readonly exceptions: number; readonly rejected: number };
  readonly wording: { readonly llm: number; readonly owner: number; readonly jira: number };
  /** Changes from the current version, by step; empty for v1. */
  readonly changes: readonly DiffView[];
  /** In path order: spine steps numbered 1…, each branch step right after the step it splits from, unnumbered, with its branch's count. */
  readonly steps: readonly PreviewStep[];
  /** Owner-accepted comment activities this version will carry, each after its anchor step (ADR-0032). */
  readonly accepted: readonly AcceptedView[];
  /** Accepted activities added or removed from the current version; empty for v1. */
  readonly acceptedChanges: readonly AcceptedChangeView[];
}

/**
 * The run's owner-accepted comment activities (ADR-0032): only stored per-item decisions count, never
 * the approve payload. No suggestions, or a fallback run, reads no decisions.
 */
async function acceptedOf(runId: string, stepKeys: readonly string[], deps: ProcedureDeps): Promise<AcceptedActivity[]> {
  const stored = await readRunSuggestions(runId, deps.client);
  if (stored === null || stored.outcome.startsWith('fallback:') || stored.suggestions.length === 0) return [];
  return acceptedActivities(stored.suggestions, await latestSuggestionDecisions(runId, deps.client), new Set(stepKeys));
}

/**
 * The run's LLM wording (`run_label`, M2-06) on its draft: `run_result` is write-once and never holds
 * it. Read only when the label step recorded `llm`, as the draft page does (`getDraft`).
 */
async function withWording(runId: string, draft: Draft, deps: ProcedureDeps): Promise<Draft> {
  if ((await deps.store.stepOutcome(runId, 'label')) !== 'llm') return draft;
  return withLlmWording(draft, storedLabels(await readRunLabels(runId, deps.client)));
}

async function versionFrom(req: ResolverRequest, ctx: ContextIds, deps: ProcedureDeps) {
  const found = await byRun(req, ctx, deps);
  if (found === null || found.draft === null) return null;
  const draft = await withWording(found.run.id, found.draft, deps);
  const edits = parseEdits(field(req.payload, 'edits'), draft.steps.map((s) => s.key));
  if (!edits.ok) return { found, error: edits.error };
  const accepted = await acceptedOf(found.run.id, draft.steps.map((s) => s.key), deps);
  const built = buildVersionSteps(draft, edits.edits, found.observed, accepted);
  return built.ok ? { found, steps: built.steps } : { found, error: built.error };
}

export async function previewApproval(req: ResolverRequest, ctx: ContextIds, deps: ProcedureDeps): Promise<ApprovePreview | BadRequest | NotFound> {
  const v = await versionFrom(req, ctx, deps);
  if (v === null) return notFound();
  const roles = await rolesOf(v.found.procedure, ctx, deps);
  if (!roles.isOwner && !roles.isAdmin) return notFound();
  if (!('steps' in v) || v.steps === undefined) return { ok: false, error: 'bad_request', reason: v.error ?? 'bad_edits' };
  const p = v.found.procedure;
  const [baseN, current] = await Promise.all([maxVersion(p.id, deps.client), getCurrent(p.id, deps.client)]);
  // Field, option and team names only feed the diff, which v1 does not have.
  const names = await nameMaps(current === null ? [] : [v.steps, current.steps], p, deps);
  const s = v.steps;
  return {
    ok: true,
    next: baseN + 1,
    baseN,
    N: s.N,
    counts: { steps: s.steps.length, splits: s.branches.length, exceptions: v.found.exceptions, rejected: s.rejected.length },
    wording: { llm: s.steps.filter((x) => x.label.source === 'llm').length, owner: s.steps.filter((x) => x.label.source === 'owner').length, jira: s.steps.filter((x) => x.label.source === 'deterministic').length },
    changes: current === null ? [] : diffViews(current.steps, s, names),
    steps: pathSteps(s, names.status),
    accepted: acceptedViews(s),
    acceptedChanges: current === null ? [] : acceptedChangeViews(current.steps, s, names.status),
  };
}

export type ApproveOutcome = { readonly ok: true; readonly n: number } | { readonly ok: false; readonly error: typeof STALE_DRAFT; readonly current: number } | BadRequest;

export async function approve(req: ResolverRequest, ctx: ContextIds, deps: ProcedureDeps): Promise<ApproveOutcome | NotFound> {
  const v = await versionFrom(req, ctx, deps);
  if (v === null || ctx.accountId === null) return notFound();
  const p = v.found.procedure;
  const roles = await rolesOf(p, ctx, deps);
  if (!roles.isOwner && !roles.isAdmin) return notFound();
  const baseN = field(req.payload, 'baseN');
  if (typeof baseN !== 'number' || !Number.isInteger(baseN) || baseN < 0) return { ok: false, error: 'bad_request', reason: 'bad_base' };
  if (!('steps' in v) || v.steps === undefined) return { ok: false, error: 'bad_request', reason: v.error ?? 'bad_edits' };
  const at = deps.now();
  const res = await approveVersion({ procedureId: p.id, baseN, steps: v.steps, approvedBy: ctx.accountId, approvedAt: at }, deps.client, deps.newId);
  if (!res.ok) return { ok: false, error: STALE_DRAFT, current: await maxVersion(p.id, deps.client) };
  // The version row is the approval; the audit row is its twin (idempotent), then a best-effort un-retire.
  await appendAudit({ kind: 'approval', idemKey: approvalKey(p.id, res.n), actorAccountId: ctx.accountId, procedureId: p.id, versionN: res.n, data: { runId: v.steps.runId, baseN, fromCases: v.steps.N, role: roles.isOwner ? 'owner' : 'admin' } }, { ...deps.client, ...deps.audit });
  await clearRetirement(p.id, at, deps.client).catch(() => undefined);
  await syncDisplayCondition(p, deps);
  await enqueuePublication(p, 'approve', deps);
  return { ok: true, n: res.n };
}

/**
 * VersionApproved / ProcedureRetired for Teamwork Graph (M3-06): enqueues the newest version's ID; the
 * consumer publishes, or deletes for a retired procedure. Best effort: a failure is logged with a
 * code and the hourly sweep catches it.
 */
async function enqueuePublication(p: ProcedureRow, cause: 'approve' | 'retire' | 'retry', deps: ProcedureDeps): Promise<void> {
  if (deps.publish === undefined) return;
  try {
    const latest = await latestVersionRef(p.id, deps.client);
    if (latest !== null) await deps.publish([latest.id]);
  } catch (err: unknown) {
    const code = typeof err === 'object' && err !== null && 'code' in err && typeof err.code === 'string' ? err.code : 'unknown';
    log('warn', 'twg_enqueue', { procedureId: p.id, cause, outcome: 'failed', code }, deps.log ?? consoleSink);
  }
}

/**
 * Rewrites the project's `trodden.procedures` property (ADR-0010 amendment, M2-12) from the work types
 * that have a current version. Best effort: a failure is logged with a code and never fails the
 * approval or retirement that triggered it.
 */
async function syncDisplayCondition(p: ProcedureRow, deps: ProcedureDeps): Promise<void> {
  if (deps.propertyJira === undefined) return;
  const projectId = p.projectId as ProjectId;
  try {
    const outcome = await writeProcedureTypes(deps.propertyJira, projectId, await typesWithCurrentVersion(projectId, deps.client));
    log('info', 'display_condition', { procedureId: p.id, outcome }, deps.log ?? consoleSink);
  } catch (err: unknown) {
    const code = typeof err === 'object' && err !== null && 'code' in err && typeof err.code === 'string' ? err.code : 'unknown';
    log('warn', 'display_condition', { procedureId: p.id, outcome: 'failed', code }, deps.log ?? consoleSink);
  }
}

// ---------------------------------------------------------------------------------------------------
// procedure.assignOwner and procedure.retire

export async function assignOwner(req: ResolverRequest, ctx: ContextIds, deps: ProcedureDeps): Promise<{ readonly ok: true } | BadRequest | NotFound> {
  const p = await byProcedureId(req, ctx, deps);
  if (p === null || ctx.accountId === null || ctx.projectId === undefined) return notFound();
  if (!(await deps.perms().isProjectAdmin(ctx.projectId))) return notFound();
  const accountId = parseAccountId(field(req.payload, 'accountId'));
  if (accountId === null) return { ok: false, error: 'bad_request', reason: 'bad_edits' };
  await setOwner(p.id, accountId, deps.client);
  await appendAudit({ kind: 'owner', idemKey: ownerKey(p.id, accountId, minuteBucket(deps.now())), actorAccountId: ctx.accountId, procedureId: p.id, data: { owner: accountId } }, { ...deps.client, ...deps.audit });
  return { ok: true };
}

export async function retire(req: ResolverRequest, ctx: ContextIds, deps: ProcedureDeps): Promise<{ readonly ok: true } | NotFound> {
  const p = await byProcedureId(req, ctx, deps);
  if (p === null || ctx.accountId === null) return notFound();
  const roles = await rolesOf(p, ctx, deps);
  if (!roles.isOwner && !roles.isAdmin) return notFound();
  const at = deps.now();
  await retireProcedure(p.id, at, deps.client);
  await appendAudit({ kind: 'retire', idemKey: retireKey(p.id, minuteBucket(at)), actorAccountId: ctx.accountId, procedureId: p.id, data: { role: roles.isOwner ? 'owner' : 'admin' } }, { ...deps.client, ...deps.audit });
  await syncDisplayCondition(p, deps);
  await enqueuePublication(p, 'retire', deps);
  return { ok: true };
}

export type RetryOutcome = { readonly ok: true; readonly twg: TwgView };

/**
 * `twg.retry` (M3-06): the owner or a project admin asks to publish the current version again. The
 * status goes back to pending (unless it is published) and `{ versionId }` is enqueued. IDs come from
 * the context; the payload names only the procedure, found inside the context project.
 */
export async function retryPublication(req: ResolverRequest, ctx: ContextIds, deps: ProcedureDeps): Promise<RetryOutcome | NotFound> {
  const p = await byProcedureId(req, ctx, deps);
  if (p === null || ctx.accountId === null) return notFound();
  const roles = await rolesOf(p, ctx, deps);
  if (!roles.isOwner && !roles.isAdmin) return notFound();
  const current = await getCurrent(p.id, deps.client);
  const latest = await latestVersionRef(p.id, deps.client);
  if (current === null || latest === null || latest.n !== current.n) return notFound();
  if (latest.status.kind === 'done') return { ok: true, twg: viewOf(latest.status) };
  await markPending(latest.id, deps.client);
  await enqueuePublication(p, 'retry', deps);
  return { ok: true, twg: { status: 'pending' } };
}

export async function searchUsers(req: ResolverRequest, ctx: ContextIds, deps: ProcedureDeps) {
  if (ctx.projectId === undefined || !(await deps.perms().isProjectAdmin(ctx.projectId))) return notFound();
  const q = field(req.payload, 'query');
  return { ok: true as const, users: await searchAssignable(deps.userJira, ctx.projectId, typeof q === 'string' ? q : '') };
}

// ---------------------------------------------------------------------------------------------------
// procedure.versions (history and diff)

interface Names {
  readonly status: (activityId: string) => string;
  readonly fields: Record<string, string>;
  /** Field ID → option ID → name, for categorical rule values (ADR-0031). */
  readonly options: OptionNames;
  /** A team option ID's name, or the ID when it is not known (ADR-0031). */
  readonly team: (optionId: string | null) => string | null;
}

async function nameMaps(versions: readonly VersionSteps[], p: ProcedureRow, deps: ProcedureDeps): Promise<Names> {
  const conditions = versions.flatMap((v) => v.branches.flatMap((b) => (b.kind !== 'rule' ? [] : isCompound(b.rule) ? b.rule.all : [b.rule])));
  const fieldIds = [...new Set(conditions.map((c) => c.fieldId))];
  const needsMeta = conditions.some((c) => c.op === 'eq' || c.op === 'in') || versions.some((v) => v.steps.some((s) => s.team !== null));
  const [statuses, fields, meta] = await Promise.all([
    statusNames(deps.userJira, p.projectId as ProjectId).catch(() => new Map<string, string>()),
    fieldNames(deps.userJira, fieldIds).catch(() => new Map<FieldId, string>()),
    needsMeta ? fieldMeta(deps.userJira, p.projectId, p.issueTypeId).catch(() => EMPTY_FIELD_META) : EMPTY_FIELD_META,
  ]);
  const status = (activityId: string): string => {
    const id = parseStatusId(activityId.replace(/^status:/, ''));
    return (id === null ? undefined : statuses.get(id)) ?? activityId;
  };
  const names = Object.fromEntries(fieldIds.flatMap((id) => {
    const name = fields.get(id) ?? meta.names.get(id);
    return name === undefined ? [] : [[id, name]];
  }));
  const options = Object.fromEntries([...meta.options].map(([id, byId]) => [id, Object.fromEntries(byId)]));
  const team = (optionId: string | null): string | null => (optionId === null ? null : (optionName(meta, optionId) ?? optionId));
  return { status, fields: names, options, team };
}

export interface SideView {
  readonly position: number;
  readonly label: string;
  readonly team: string | null;
  readonly n: number;
  readonly N: number;
  /** `toPlain` of the rule, "owner-decides", or null when the step is not a branch. */
  readonly rule: string | null;
}
export interface DiffView {
  readonly kind: DiffRow['kind'];
  readonly key: string;
  /** The Jira name of the step, resolved now. */
  readonly step: string;
  readonly before: SideView | null;
  readonly after: SideView | null;
}

function sideView(s: StepSide | null, name: string, names: Names): SideView | null {
  if (s === null) return null;
  const rule = s.rule === null ? null : s.rule.kind === 'owner-decides' ? 'owner-decides' : toPlain(s.rule.rule, names.fields, names.options);
  return { position: s.position, label: s.label ?? name, team: names.team(s.team), n: s.support.n, N: s.support.N, rule };
}

function diffView(r: DiffRow, names: Names): DiffView {
  const name = names.status(r.key);
  return { kind: r.kind, key: r.key, step: name, before: sideView(r.before, name, names), after: sideView(r.after, name, names) };
}

/**
 * The diff as the reader sees it. A "reworded" row whose rendered labels match is dropped: only the
 * stored wording source changed (e.g. a Jira name before #113, the same text as LLM wording after),
 * so nothing on screen or in the served text differs (BL-01 7736934124).
 */
function diffViews(a: VersionSteps, b: VersionSteps, names: Names): DiffView[] {
  return diff(a, b)
    .map((r) => diffView(r, names))
    .filter((v) => v.kind !== 'reworded' || v.before?.label !== v.after?.label);
}

export interface VersionsView {
  /** `twg` is the Teamwork Graph status, on the current version only: the one that is published. */
  readonly versions: readonly { readonly n: number; readonly approvedAt: number; readonly fromCases: number; readonly approver: ActorDisplay; readonly current: boolean; readonly twg: TwgView | null }[];
  /** The viewer may press Retry (the owner or a project admin). */
  readonly canRetry: boolean;
  readonly diff: { readonly from: number; readonly to: number; readonly rows: readonly DiffView[]; readonly accepted: readonly AcceptedChangeView[] } | null;
}

function pick(list: readonly VersionRow[], n: unknown): VersionRow | undefined {
  return typeof n === 'number' ? list.find((v) => v.n === n) : undefined;
}

export async function versions(req: ResolverRequest, ctx: ContextIds, deps: ProcedureDeps): Promise<VersionsView | NotFound> {
  const p = await byProcedureId(req, ctx, deps);
  if (p === null) return notFound();
  const [list, current, latest, roles] = await Promise.all([listVersions(p.id, deps.client), getCurrent(p.id, deps.client), latestVersionRef(p.id, deps.client), rolesOf(p, ctx, deps)]);
  const approver = (v: VersionRow) => actorOf(v.approvedBy, v.approvedBy === p.ownerAccountId ? 'owner' : 'admin', p, ctx, deps);
  const twgOf = (v: VersionRow): TwgView | null => (current?.n === v.n && latest?.n === v.n ? viewOf(latest.status) : null);
  const rows = await Promise.all(list.map(async (v) => ({ n: v.n, approvedAt: v.approvedAt, fromCases: v.fromCases, approver: await approver(v), current: current?.n === v.n, twg: twgOf(v) })));
  const canRetry = roles.isOwner || roles.isAdmin;
  const to = pick(list, field(req.payload, 'to')) ?? list[0];
  const from = pick(list, field(req.payload, 'from')) ?? list.find((v) => to !== undefined && v.n < to.n);
  if (to === undefined || from === undefined) return { versions: rows, canRetry, diff: null };
  const names = await nameMaps([from.steps, to.steps], p, deps);
  return { versions: rows, canRetry, diff: { from: from.n, to: to.n, rows: diffViews(from.steps, to.steps, names), accepted: acceptedChangeViews(from.steps, to.steps, names.status) } };
}

// ---------------------------------------------------------------------------------------------------
// procedure.skillMd (M2-11)

export interface SkillMdDeps {
  /** M2-09's action deps: Jira and permissions as the user, SQL, KVS, the kill switch, names. */
  readonly action: ActionDeps;
  readonly mcpUrl: () => string | null;
}

export function forgeSkillMdDeps(): SkillMdDeps {
  return { action: forgeActionDeps(), mcpUrl: mcpServerUrl };
}

export type SkillMdView =
  | { readonly ok: true; readonly status: 'ok'; readonly fileName: string; readonly text: string; readonly version: number }
  | { readonly ok: true; readonly status: 'none' | 'paused' };

/**
 * The current version as `skill.md`, for a procedure in the context project. The read goes through
 * M2-09's core as the user (project resolved and Browse checked again, the one renderer) and writes
 * an `agent_read` row with `surface = skill_md`. The kill switch pauses it like every agent surface.
 */
export async function skillMd(req: ResolverRequest, ctx: ContextIds, deps: SkillMdDeps): Promise<SkillMdView | NotFound> {
  const id = parseProcedureId(field(req.payload, 'procedureId'));
  if (id === null || ctx.projectId === undefined || ctx.accountId === null) return notFound();
  const p = await findProcedure(id, ctx.projectId, deps.action.sql);
  const issueTypeId = parseIssueTypeId(p?.issueTypeId);
  if (p === null || issueTypeId === null) return notFound();
  if (await deps.action.isPaused()) return { ok: true, status: 'paused' };
  const subject = await resolveType(deps.action.jira, deps.action.permissions, { projectKey: ctx.projectId, issueTypeId });
  if (subject === null) return notFound();
  const read = await servedProcedure(subject, ctx.accountId, 'skill_md', deps.action);
  if (read.status !== 'ok') return { ok: true, status: 'none' };
  return { ok: true, status: 'ok', fileName: skillMdFileName(read.procedure), text: toSkillMd(read.procedure, { serverUrl: deps.mcpUrl() }), version: read.procedure.version };
}
