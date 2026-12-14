import { asArray, asString, isRecord, JiraError, jiraJson, type JiraTransport } from '../../adapters/jira/http';
import { getProcedureSettings } from '../../adapters/kvs/store';
import { canBrowse } from '../../adapters/permissions';
import { appendToolRead } from '../../adapters/sql/audit';
import { listProcedures as listProcedureRows, type ListedProcedureRow } from '../../adapters/sql/versions';
import { parseProjectId, type AccountId, type ProjectId } from '../../domain/ids';
import { listedProcedure, OWNER_FALLBACK, toListText, type ListedProcedure } from '../../domain/render/procedure';
import { forgeActionDeps, principalOf, PROJECT_KEY, refuse, runTool, type ActionDeps, type RefusalStatus } from '../action/get-approved-procedure';

/**
 * The MCP tool `list-procedures` (M2-11, ADR-0009): the procedures the calling user can Browse, from
 * **one** bulk permission call (M1-05) over the projects that have procedures. Shares M2-09's core:
 * the user is only `context.principal.accountId`, the kill switch answers `paused`, a project the user
 * cannot see answers `not_found` (ADR-0011), and an ok call writes one `agent_read` row (`surface =
 * mcp`). Read-only. Names (project key, work type) are read as the user and fall back to IDs.
 */

export const TOOL = 'list-procedures';
/** Project name lookups per call: a site with more projects lists the rest by ID. */
export const NAME_LOOKUPS_MAX = 20;

export type ListResult =
  | { readonly status: 'ok'; readonly text: string; readonly procedures: readonly ListedProcedure[] }
  | { readonly status: RefusalStatus; readonly text: string };

/** `{ projectKey }` (optional, upper-cased and trimmed) or `null` for a malformed key. */
export function parseListInput(payload: unknown): { readonly projectKey: string | null } | null {
  const raw = isRecord(payload) ? payload.projectKey : undefined;
  if (raw === undefined || raw === null || (typeof raw === 'string' && raw.trim() === '')) return { projectKey: null };
  const key = typeof raw === 'string' ? raw.trim().toUpperCase() : '';
  return PROJECT_KEY.test(key) ? { projectKey: key } : null;
}

interface ProjectNames {
  readonly key: string;
  /** Issue type ID → name. */
  readonly types: ReadonlyMap<string, string>;
}

function projectNames(body: unknown): ProjectNames | null {
  if (!isRecord(body)) return null;
  const types = new Map(asArray(body.issueTypes).flatMap((t) => (isRecord(t) && asString(t.id) !== null && asString(t.name) !== null ? [[asString(t.id) as string, asString(t.name) as string]] : [])));
  return { key: asString(body.key) ?? '', types };
}

/** `GET /project/{idOrKey}` as the user; 401/403/404 → null. Not a visibility check (recorded P7). */
async function getProject(jira: JiraTransport, idOrKey: string): Promise<unknown> {
  try {
    return await jiraJson(jira, { method: 'GET', path: `/rest/api/3/project/${idOrKey}` });
  } catch (err: unknown) {
    if (err instanceof JiraError && (err.code === 'not_found' || err.code === 'forbidden')) return null;
    throw err;
  }
}

/** Names for the visible projects, in parallel, each failing soft to IDs. */
async function namesOf(projectIds: readonly ProjectId[], jira: JiraTransport): Promise<Map<string, ProjectNames>> {
  const pairs = await Promise.all(projectIds.slice(0, NAME_LOOKUPS_MAX).map(async (id) => [id, projectNames(await getProject(jira, id).catch(() => null))] as const));
  return new Map(pairs.flatMap(([id, n]) => (n === null ? [] : [[id as string, n]])));
}

/** Each owner per its procedure's "Show names" setting: a name, else "the procedure owner"; null without an owner. */
async function ownersOf(rows: readonly ListedProcedureRow[], deps: ActionDeps): Promise<Map<string, string | null>> {
  const settings = await Promise.all(rows.map((r) => getProcedureSettings(r.procedureId, deps.store).catch(() => ({ showNames: false }))));
  const named = [...new Set(rows.flatMap((r, i) => (settings[i]?.showNames === true && r.ownerAccountId !== null ? [r.ownerAccountId] : [])))];
  const names = named.length === 0 ? new Map<string, string>() : await deps.names(named).catch(() => new Map<string, string>());
  return new Map(rows.map((r, i) => [r.procedureId as string, r.ownerAccountId === null ? null : settings[i]?.showNames === true ? (names.get(r.ownerAccountId) ?? OWNER_FALLBACK) : OWNER_FALLBACK]));
}

/** The tool core: list what `accountId` may Browse. */
export async function listProcedures(payload: unknown, accountId: AccountId | null, deps: ActionDeps): Promise<ListResult> {
  const input = parseListInput(payload);
  if (input === null) return refuse('invalid_input');
  if (await deps.isPaused()) return refuse('paused');
  if (accountId === null) return refuse('not_found');
  let scope: { readonly id: ProjectId; readonly names: ProjectNames | null } | null = null;
  if (input.projectKey !== null) {
    const body = await getProject(deps.jira, input.projectKey);
    const id = isRecord(body) ? parseProjectId(asString(body.id)) : null;
    if (id === null) return refuse('not_found');
    scope = { id, names: projectNames(body) };
  }
  const rows = await listProcedureRows(scope?.id ?? null, deps.sql);
  const projectIds = scope !== null ? [scope.id] : [...new Set(rows.map((r) => r.projectId))];
  const allowed = projectIds.length === 0 ? new Set<ProjectId>() : await canBrowse(projectIds, deps.permissions);
  if (scope !== null && !allowed.has(scope.id)) return refuse('not_found');
  const visible = rows.filter((r) => allowed.has(r.projectId));
  const names = scope !== null && scope.names !== null ? new Map<string, ProjectNames>([[scope.id, scope.names]]) : await namesOf([...new Set(visible.map((r) => r.projectId))], deps.jira);
  const owners = await ownersOf(visible, deps);
  const procedures = visible.map((r) => {
    const n = names.get(r.projectId);
    return listedProcedure({ name: n?.types.get(r.issueTypeId) ?? r.issueTypeId, projectKey: n?.key || r.projectId, issueTypeId: r.issueTypeId, version: r.currentN, owner: owners.get(r.procedureId) ?? null });
  });
  await appendToolRead({ surface: 'mcp', accountId, tool: TOOL, count: procedures.length }, { ...deps.sql, now: deps.now });
  return { status: 'ok', text: toListText(procedures), procedures };
}

export function runListProcedures(payload: unknown, context: unknown, deps: ActionDeps): Promise<ListResult> {
  return runTool(() => listProcedures(payload, principalOf(context), deps), { surface: 'mcp', tool: TOOL, versionOf: () => undefined }, deps);
}

/** The Forge function (`manifest.yml`: function `list-procedures-fn`). */
export const handler = (payload: unknown, context: unknown): Promise<ListResult> => runListProcedures(payload, context, forgeActionDeps());
