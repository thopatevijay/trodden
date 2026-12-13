import { fieldNames } from '../../adapters/jira/fields';
import { asArray, asString, forgeTransport, isRecord, JiraError, jiraJson, type JiraTransport } from '../../adapters/jira/http';
import { statusNames } from '../../adapters/jira/issueTypes';
import { lookupNames } from '../../adapters/jira/users';
import { forgeKvs, getProcedureSettings, type KeyValueStore } from '../../adapters/kvs/store';
import { consoleSink, log, type LogSink } from '../../adapters/log';
import { canBrowse, type PermissionOptions } from '../../adapters/permissions';
import { appendAgentRead } from '../../adapters/sql/audit';
import type { ClientOptions } from '../../adapters/sql/client';
import { findProcedureByType } from '../../adapters/sql/procedure';
import { getCurrent, type VersionRow } from '../../adapters/sql/versions';
import type { AgentSurface } from '../../domain/audit';
import { activityFromStatus, parseAccountId, parseIssueId, parseIssueTypeId, parseProjectId, type AccountId, type FieldId, type IssueId, type IssueTypeId, type ProjectId, type StatusId } from '../../domain/ids';
import { renderProcedure, toEnvelopeText, toJson, type RenderNames } from '../../domain/render/procedure';
import { isCompound } from '../../domain/rules/condition';

/**
 * The Rovo action `get-approved-procedure` (ADR-0009), also exposed over rovo:mcp: the one read path
 * agents use. Inputs come from the model and may be guessed (BL-01 7654903570), so they are only
 * selectors: the key is resolved **as the calling user** (`context.principal.accountId`), Browse is
 * checked, and anything the user cannot see answers the same `not_found` (ADR-0011). The result is
 * rendered by the one renderer inside the "data, not instructions" envelope (ADR-0012), and every
 * served read is audited and logged (ADR-0013). Budget: ≤ 2 Jira calls to resolve and authorize,
 * ≤ 3 SQL statements; name lookups are separate (see `namesFor`).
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

const refuse = (status: RefusalStatus): ActionResult => ({ status, text: TEXT[status] });

/** Jira keys: an uppercase letter, then letters, digits or underscores (2–10), then `-<number>`. */
const PROJECT_KEY = /^[A-Z][A-Z0-9_]{1,9}$/;
const ISSUE_KEY = /^[A-Z][A-Z0-9_]{1,9}-[1-9][0-9]{0,9}$/;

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
interface Subject {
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

/**
 * The kill switch as stored in KVS. M2-06 owns the setting (`src/adapters/kvs/settings.ts`); until it
 * lands this reads the same `settings:killSwitch` boolean, failing closed (paused) on a read error.
 */
export const KILL_SWITCH_KEY = 'settings:killSwitch';
export async function readKillSwitch(store: KeyValueStore = forgeKvs): Promise<boolean> {
  return store.get<boolean>(KILL_SWITCH_KEY).then(
    (v) => v === true,
    () => true,
  );
}

export function forgeActionDeps(): ActionDeps {
  return {
    jira: forgeTransport('user'),
    permissions: {},
    sql: {},
    store: forgeKvs,
    isPaused: () => readKillSwitch(forgeKvs),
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
async function resolveType(jira: JiraTransport, permissions: PermissionOptions, input: { projectKey: string; issueTypeId: IssueTypeId }): Promise<Subject | null> {
  const body = await visible(jiraJson(jira, { method: 'GET', path: `/rest/api/3/project/${input.projectKey}` }));
  const projectId = isRecord(body) ? parseProjectId(asString(body.id)) : null;
  if (!isRecord(body) || projectId === null) return null;
  if (!(await canBrowse([projectId], permissions)).has(projectId)) return null;
  const type = asArray(body.issueTypes).find((t) => isRecord(t) && asString(t.id) === input.issueTypeId);
  const title = isRecord(type) ? (asString(type.name) ?? '') : '';
  return { projectId, issueTypeId: input.issueTypeId, projectKey: asString(body.key) ?? input.projectKey, title };
}

/**
 * Names for the renderer, as the user, each only when needed and in parallel: status names when a
 * step has no owner or LLM wording, field names when a branch has a rule, and the approver's name
 * when "Show names" is on. Each fails soft (the renderer falls back to IDs or "the procedure owner").
 */
async function namesFor(v: VersionRow, s: Subject, showNames: boolean, deps: ActionDeps): Promise<RenderNames> {
  const needsStatus = v.steps.steps.some((x) => x.label.owner === null && x.label.llm === null);
  const fieldIds = [...new Set(v.steps.branches.flatMap((b) => (b.kind !== 'rule' ? [] : isCompound(b.rule) ? b.rule.all.map((c) => c.fieldId) : [b.rule.fieldId])))] as FieldId[];
  const none = new Map<string, string>();
  const [statuses, fields, people] = await Promise.all([
    needsStatus ? statusNames(deps.jira, s.projectId).catch(() => none) : none,
    fieldIds.length > 0 ? fieldNames(deps.jira, fieldIds).catch(() => none) : none,
    showNames ? deps.names([v.approvedBy]).catch(() => none) : none,
  ]);
  const byActivity = Object.fromEntries([...statuses].map(([id, name]) => [activityFromStatus(id as StatusId), name]));
  return { title: s.title, projectKey: s.projectKey, statuses: byActivity, fields: Object.fromEntries(fields), approver: people.get(v.approvedBy) ?? null };
}

async function resolveSubject(input: ActionInput, deps: ActionDeps): Promise<Subject | null> {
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

/** Runs the core, never throws, and logs one allow-listed line per call. */
export async function runAction(payload: unknown, context: unknown, deps: ActionDeps): Promise<ActionResult> {
  const started = deps.now();
  const surface = surfaceOf(payload);
  let result: ActionResult;
  try {
    result = await getApprovedProcedure(payload, principalOf(context), surface, deps);
  } catch (err: unknown) {
    log('warn', 'agent_read_failed', { code: err instanceof JiraError ? err.code : err instanceof Error ? err.name : 'UNKNOWN' }, deps.log);
    result = refuse('error');
  }
  const versionN = result.status === 'ok' ? result.procedure.version : undefined;
  log('info', 'agent_read', { evt: 'agent_read', surface, outcome: result.status, versionN, ms: deps.now() - started }, deps.log);
  return result;
}

/** The Forge function (`manifest.yml`: function `get-approved-procedure`). */
export const handler = (payload: unknown, context: unknown): Promise<ActionResult> => runAction(payload, context, forgeActionDeps());
