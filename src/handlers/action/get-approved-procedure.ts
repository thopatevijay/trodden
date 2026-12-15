import { EMPTY_FIELD_META, fieldMeta, fieldNamesByIds, optionName } from '../../adapters/jira/fields';
import { asArray, asString, forgeTransport, isRecord, JiraError, jiraJson, type JiraTransport } from '../../adapters/jira/http';
import { statusNames } from '../../adapters/jira/issueTypes';
import { correlationId, metered, meteredPermissions } from '../../adapters/jira/points';
import { lookupNames } from '../../adapters/jira/users';
import { getKillSwitch } from '../../adapters/kvs/settings';
import { forgeKvs, getProcedureSettings, type KeyValueStore } from '../../adapters/kvs/store';
import { consoleSink, log, type LogSink } from '../../adapters/log';
import { asUserPermissionTransport, canBrowse, type PermissionOptions } from '../../adapters/permissions';
import { appendAgentRead } from '../../adapters/sql/audit';
import { SqlError, type ClientOptions } from '../../adapters/sql/client';
import { findProcedureByType } from '../../adapters/sql/procedure';
import { getCurrent, type VersionRow } from '../../adapters/sql/versions';
import type { AgentSurface } from '../../domain/audit';
import { activityFromStatus, parseAccountId, parseIssueId, parseIssueTypeId, parseProjectId, type AccountId, type IssueId, type IssueTypeId, type ProjectId, type StatusId } from '../../domain/ids';
import { renderProcedure, toEnvelopeText, toJson, type RenderNames } from '../../domain/render/procedure';
import { isCompound } from '../../domain/rules/condition';

/**
 * The Rovo action `get-approved-procedure` (ADR-0009), also exposed over rovo:mcp: the one read path
 * agents use. Inputs come from the model and may be guessed (BL-01 7654903570), so they are only
 * selectors: the key is resolved **as the calling user** (`context.principal.accountId`), Browse is
 * checked, and anything the user cannot see answers the same `not_found` (ADR-0011). The result is
 * rendered by the one renderer inside the "data, not instructions" envelope (ADR-0012), and every
 * served read is audited and logged (ADR-0013). Budget (AC 7 as amended): ≤ 5 Jira calls (≤ 2 to resolve and authorize,
 * ≤ 3 for names, see `namesFor`) and ≤ 3 SQL statements.
 */

export const TEXT = {
  none: "No approved procedure for this work type. Do not invent one; ask the project's procedure owner.",
  not_found: 'No procedure found.',
  paused: 'Trodden is paused by a site admin.',
  invalid_input: 'Give either issueKey, or projectKey and issueTypeId.',
  error: 'Trodden could not read the procedure right now. Do not invent one; try again later.',
} as const;

export type RefusalStatus = keyof typeof TEXT;
export type ActionResult =
  | { readonly status: 'ok'; readonly text: string; readonly procedure: ReturnType<typeof toJson> }
  | { readonly status: RefusalStatus; readonly text: string };

export const refuse = (status: RefusalStatus): { readonly status: RefusalStatus; readonly text: string } => ({ status, text: TEXT[status] });

/** Jira keys: an uppercase letter, then letters, digits or underscores (2–10), then `-<number>`. */
export const PROJECT_KEY = /^[A-Z][A-Z0-9_]{1,9}$/;
export const ISSUE_KEY = /^[A-Z][A-Z0-9_]{1,9}-[1-9][0-9]{0,9}$/;

export type ActionInput = { readonly kind: 'issue'; readonly issueKey: string } | { readonly kind: 'type'; readonly projectKey: string; readonly issueTypeId: IssueTypeId };

const field = (o: Record<string, unknown>, k: string): string | null => {
  const v = o[k];
  return typeof v === 'string' && v.trim() !== '' ? v.trim() : null;
};

/** Exactly one form, with the key patterns checked; `null` otherwise. Keys are upper-cased first. */
export function parseInput(payload: unknown): ActionInput | null {
  if (!isRecord(payload)) return null;
  const issueKey = field(payload, 'issueKey')?.toUpperCase() ?? null;
  const projectKey = field(payload, 'projectKey')?.toUpperCase() ?? null;
  const issueTypeId = field(payload, 'issueTypeId');
  if (issueKey !== null) return projectKey === null && issueTypeId === null && ISSUE_KEY.test(issueKey) ? { kind: 'issue', issueKey } : null;
  const typeId = parseIssueTypeId(issueTypeId);
  return projectKey !== null && PROJECT_KEY.test(projectKey) && typeId !== null ? { kind: 'type', projectKey, issueTypeId: typeId } : null;
}

/** What the input resolved to, as the user. */
export interface Subject {
  readonly projectId: ProjectId;
  readonly projectKey: string;
  readonly issueTypeId: IssueTypeId;
  readonly title: string;
  readonly issueId?: IssueId;
}

export interface ActionDeps {
  /** Jira as the calling user. */
  readonly jira: JiraTransport;
  readonly permissions: PermissionOptions;
  readonly sql: ClientOptions;
  readonly store: KeyValueStore;
  /** The admin kill switch (ADR-0013). */
  readonly isPaused: () => Promise<boolean>;
  /** Display names as the user; called only with "Show names" on. */
  readonly names: (accountIds: readonly string[]) => Promise<Map<string, string>>;
  readonly now: () => number;
  readonly log: LogSink;
}

/** The admin kill switch (M2-06 `getKillSwitch`), failing closed: an unreadable switch counts as on. */
export function isPaused(store: KeyValueStore = forgeKvs): Promise<boolean> {
  return getKillSwitch(store).catch(() => true);
}

/** One per invocation (action, MCP tool or resolver): every Jira call of the read is metered under one ID (M3-11). */
export function forgeActionDeps(): ActionDeps {
  const meter = { flow: 'agent', runId: correlationId('agt') } as const;
  return {
    jira: metered(forgeTransport('user'), meter),
    permissions: { transport: meteredPermissions(asUserPermissionTransport, meter) },
    sql: {},
    store: forgeKvs,
    isPaused: () => isPaused(forgeKvs),
    names: (ids) => lookupNames(ids),
    now: Date.now,
    log: consoleSink,
  };
}

/** A 404, 401 or 403 is "not visible to this user": `null`. Anything else propagates. */
async function visible<T>(p: Promise<T>): Promise<T | null> {
  try {
    return await p;
  } catch (err: unknown) {
    if (err instanceof JiraError && (err.code === 'not_found' || err.code === 'forbidden')) return null;
    throw err;
  }
}

/** `GET /issue/{key}` as the user: a 200 is itself the Browse proof (recorded P7: 404 without Browse). */
async function resolveIssue(jira: JiraTransport, issueKey: string): Promise<Subject | null> {
  const body = await visible(jiraJson(jira, { method: 'GET', path: `/rest/api/3/issue/${issueKey}?fields=project,issuetype` }));
  if (!isRecord(body) || !isRecord(body.fields)) return null;
  const { project, issuetype } = body.fields;
  if (!isRecord(project) || !isRecord(issuetype)) return null;
  const projectId = parseProjectId(asString(project.id));
  const issueTypeId = parseIssueTypeId(asString(issuetype.id));
  const issueId = parseIssueId(asString(body.id));
  if (projectId === null || issueTypeId === null || issueId === null) return null;
  return { projectId, issueTypeId, issueId, projectKey: asString(project.key) ?? '', title: asString(issuetype.name) ?? '' };
}

/** `GET /project/{key}` (a 200 even for a site admin without Browse, recorded P7), then Browse (M1-05). */
export async function resolveType(jira: JiraTransport, permissions: PermissionOptions, input: { projectKey: string; issueTypeId: IssueTypeId }): Promise<Subject | null> {
  const body = await visible(jiraJson(jira, { method: 'GET', path: `/rest/api/3/project/${input.projectKey}` }));
  const projectId = isRecord(body) ? parseProjectId(asString(body.id)) : null;
  if (!isRecord(body) || projectId === null) return null;
  if (!(await canBrowse([projectId], permissions)).has(projectId)) return null;
  const type = asArray(body.issueTypes).find((t) => isRecord(t) && asString(t.id) === input.issueTypeId);
  const title = isRecord(type) ? (asString(type.name) ?? '') : '';
  return { projectId, issueTypeId: input.issueTypeId, projectKey: asString(body.key) ?? input.projectKey, title };
}

/** The names part of the budget (AC 7 as amended): at most 3 Jira calls. */
export const NAME_CALLS = 3;

/**
 * Names for the renderer, as the user, each only when needed and in parallel: status names when a
 * step has no owner or LLM wording, field names when a branch has a rule, the work type's create
 * metadata when a step has a team or a rule has a categorical value (ADR-0031: option IDs named now,
 * never stored), and the approver's name when "Show names" is on. Create metadata also names fields,
 * so the rule fields' lookup (`field/search?id=…`, 1 + k points; ADR-0020 design response to M3-11)
 * runs beside it only while the names budget has room. Each fails soft (the renderer falls back to
 * IDs or "the procedure owner"). Also used as the app by the Teamwork Graph consumer (M3-06).
 */
export async function namesFor(v: Pick<VersionRow, 'steps' | 'approvedBy'>, s: Pick<Subject, 'projectId' | 'issueTypeId' | 'projectKey' | 'title'>, showNames: boolean, deps: Pick<ActionDeps, 'jira' | 'names'>): Promise<RenderNames> {
  const needsStatus = v.steps.steps.some((x) => x.label.owner === null && x.label.llm === null);
  const conditions = v.steps.branches.flatMap((b) => (b.kind !== 'rule' ? [] : isCompound(b.rule) ? b.rule.all : [b.rule]));
  const fieldIds = [...new Set(conditions.map((c) => c.fieldId))];
  const categorical = [...new Set(conditions.filter((c) => c.op === 'eq' || c.op === 'in').map((c) => c.fieldId))];
  const teams = [...new Set(v.steps.steps.flatMap((x) => (x.team === null ? [] : [x.team])))];
  const needsMeta = teams.length > 0 || categorical.length > 0;
  const spare = NAME_CALLS - Number(needsStatus) - Number(showNames) - Number(needsMeta);
  const none = new Map<string, string>();
  const [statuses, fields, meta, people] = await Promise.all([
    needsStatus ? statusNames(deps.jira, s.projectId).catch(() => none) : none,
    fieldIds.length > 0 && spare > 0 ? fieldNamesByIds(deps.jira, fieldIds).catch(() => none) : none,
    needsMeta ? fieldMeta(deps.jira, s.projectId, s.issueTypeId).catch(() => EMPTY_FIELD_META) : EMPTY_FIELD_META,
    showNames ? deps.names([v.approvedBy]).catch(() => none) : none,
  ]);
  const byActivity = Object.fromEntries([...statuses].map(([id, name]) => [activityFromStatus(id as StatusId), name]));
  const fieldNamesById = Object.fromEntries(fieldIds.flatMap((id) => {
    const name = fields.get(id) ?? meta.names.get(id);
    return name === undefined ? [] : [[id, name]];
  }));
  const options = Object.fromEntries(categorical.flatMap((id) => {
    const byId = meta.options.get(id);
    return byId === undefined ? [] : [[id, Object.fromEntries(byId)]];
  }));
  const teamNames = Object.fromEntries(teams.flatMap((id) => {
    const name = optionName(meta, id);
    return name === undefined ? [] : [[id, name]];
  }));
  return { title: s.title, projectKey: s.projectKey, statuses: byActivity, fields: fieldNamesById, options, teams: teamNames, approver: people.get(v.approvedBy) ?? null };
}

export async function resolveSubject(input: ActionInput, deps: ActionDeps): Promise<Subject | null> {
  return input.kind === 'issue' ? resolveIssue(deps.jira, input.issueKey) : resolveType(deps.jira, deps.permissions, input);
}

/** The handler core, shared with MCP and `skill.md` (M2-11): the surface is the caller's. */
export async function getApprovedProcedure(payload: unknown, accountId: AccountId | null, surface: AgentSurface, deps: ActionDeps): Promise<ActionResult> {
  const input = parseInput(payload);
  if (input === null) return refuse('invalid_input');
  if (await deps.isPaused()) return refuse('paused');
  if (accountId === null) return refuse('not_found');
  const subject = await resolveSubject(input, deps);
  if (subject === null) return refuse('not_found');
  return servedProcedure(subject, accountId, surface, deps);
}

/**
 * The read after authorization, shared with `skill.md` (M2-11): the subject was resolved and its Browse
 * checked as `accountId`. Renders the current version and audits the read for `surface`.
 */
export async function servedProcedure(subject: Subject, accountId: AccountId, surface: AgentSurface, deps: ActionDeps): Promise<ActionResult> {
  const procedureId = await findProcedureByType(subject.projectId, subject.issueTypeId, deps.sql);
  const version = procedureId === null ? null : await getCurrent(procedureId, deps.sql);
  if (procedureId === null || version === null) return refuse('none');
  const { showNames } = await getProcedureSettings(procedureId, deps.store);
  const model = renderProcedure(version, await namesFor(version, subject, showNames, deps), { showNames });
  await appendAgentRead({ surface, accountId, procedureId, versionN: version.n, ...(subject.issueId === undefined ? {} : { issueId: subject.issueId }) }, { ...deps.sql, now: deps.now });
  return { status: 'ok', text: toEnvelopeText(model), procedure: toJson(model) };
}

/** Rovo Chat sends `payload.context.agentId`; an MCP client's call carries no agent (recorded M0-05). */
export function surfaceOf(payload: unknown): AgentSurface {
  const ctx = isRecord(payload) ? payload.context : undefined;
  return isRecord(ctx) && typeof ctx.agentId === 'string' ? 'action' : 'mcp';
}

/** The user is only ever `context.principal.accountId`, never a payload field (M0-05). */
export function principalOf(context: unknown): AccountId | null {
  const principal = isRecord(context) ? context.principal : undefined;
  return parseAccountId(isRecord(principal) ? principal.accountId : undefined);
}

/**
 * Runs a tool core (this action, or an M2-11 MCP tool), never throws, and logs one allow-listed
 * `agent_read` line per call; MCP tools add their `tool` key.
 */
export async function runTool<R extends { readonly status: string }>(
  core: () => Promise<R>,
  opts: { readonly surface: AgentSurface; readonly versionOf: (r: R) => number | undefined; readonly tool?: string },
  deps: Pick<ActionDeps, 'now' | 'log'>,
): Promise<R | ReturnType<typeof refuse>> {
  const started = deps.now();
  let result: R | ReturnType<typeof refuse>;
  try {
    result = await core();
  } catch (err: unknown) {
    log('warn', 'agent_read_failed', { code: err instanceof JiraError || err instanceof SqlError ? err.code : err instanceof Error ? err.name : 'UNKNOWN', tool: opts.tool }, deps.log);
    result = refuse('error');
  }
  const versionN = result.status === 'error' ? undefined : opts.versionOf(result as R);
  log('info', 'agent_read', { evt: 'agent_read', surface: opts.surface, tool: opts.tool, outcome: result.status, versionN, ms: deps.now() - started }, deps.log);
  return result;
}

/** Runs the core, never throws, and logs one allow-listed line per call. */
export function runAction(payload: unknown, context: unknown, deps: ActionDeps): Promise<ActionResult> {
  const surface = surfaceOf(payload);
  return runTool(() => getApprovedProcedure(payload, principalOf(context), surface, deps), { surface, versionOf: (r) => (r.status === 'ok' ? r.procedure.version : undefined) }, deps);
}

/** The Forge function (`manifest.yml`: function `get-approved-procedure`). */
export const handler = (payload: unknown, context: unknown): Promise<ActionResult> => runAction(payload, context, forgeActionDeps());
