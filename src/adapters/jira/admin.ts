import api, { assumeTrustedRoute } from '@forge/api';
import { isReservedStatusName } from '../../domain/sample/refund-ground-truth';

/**
 * Jira administration for the sample workspace (ADR-0021, M2-04): project, fields, screens, work
 * type, statuses, workflow and scheme, following M0-02's measured call sequence
 * (`docs/evidence/sample-schema-plan.md`, replayed from `fixtures/sample-schema/`).
 *
 * None of these calls is idempotent in Jira (BL-01 7653265516), so every `ensure…` looks the object
 * up first and creates only what is missing, reporting `created` so the caller records it. Paths are
 * built from checked IDs and URI-encoded names only. Errors carry a code, the status and the path,
 * never a response body (ADR-0012).
 */

export type AdminMethod = 'GET' | 'POST' | 'PUT' | 'DELETE';

export interface AdminRequest {
  readonly method: AdminMethod;
  readonly path: string;
  readonly body?: unknown;
}

export interface AdminResponse {
  readonly status: number;
  /** Seconds from `Retry-After` on a 429, else `null`. */
  readonly retryAfter: number | null;
  readonly body: unknown;
}

/** One HTTP call to Jira. Tests replay `fixtures/sample-schema/`. */
export type AdminTransport = (req: AdminRequest) => Promise<AdminResponse>;

/**
 * `no_transition`, `workflow_mismatch`, `transition_refused` and `edit_refused` name a seed step Jira
 * refused (ADR-0021 amendment 2026-12-22); `foreign_workflow`: no free name was left for the sample's
 * workflow or scheme.
 */
export type AdminErrorCode = 'rate_limited' | 'forbidden' | 'not_found' | 'jira_error' | 'timeout' | 'bad_response' | 'no_transition' | 'workflow_mismatch' | 'transition_refused' | 'edit_refused' | 'foreign_workflow';

export class AdminError extends Error {
  constructor(
    readonly code: AdminErrorCode,
    readonly status: number | null,
    readonly path: string,
    readonly retryAfter: number | null = null,
    /** Keys of Jira's `errors` object (field IDs), never its messages (ADR-0012). */
    readonly errorKeys: readonly string[] = [],
  ) {
    super(`Jira ${code}${status === null ? '' : ` (${status})`}: ${path.split('?')[0] ?? path}`);
    this.name = 'AdminError';
  }
}

export const ADMIN_TIMEOUT_MS = 10_000;

function retryAfterOf(value: string | null): number | null {
  const n = value === null ? Number.NaN : Number(value);
  return Number.isFinite(n) && n >= 0 ? n : null;
}

/** The real transport: as the clicking admin (resolvers) or as the app (queue consumers). */
export function forgeAdminTransport(as: 'user' | 'app', timeoutMs = ADMIN_TIMEOUT_MS): AdminTransport {
  return async (req) => {
    const client = as === 'user' ? api.asUser() : api.asApp();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new AdminError('timeout', null, req.path)), timeoutMs);
    });
    try {
      const call = client.requestJira(assumeTrustedRoute(req.path), {
        method: req.method,
        headers: { Accept: 'application/json', ...(req.body === undefined ? {} : { 'Content-Type': 'application/json' }) },
        ...(req.body === undefined ? {} : { body: JSON.stringify(req.body) }),
      });
      const res = await Promise.race([call, timeout]);
      const text = await Promise.race([res.text(), timeout]);
      let body: unknown = null;
      try {
        body = text === '' ? null : JSON.parse(text);
      } catch {
        body = null;
      }
      return { status: res.status, retryAfter: retryAfterOf(res.headers.get('retry-after')), body };
    } finally {
      clearTimeout(timer);
    }
  };
}

function codeFor(status: number): AdminErrorCode {
  if (status === 429) return 'rate_limited';
  if (status === 404) return 'not_found';
  if (status === 401 || status === 403) return 'forbidden';
  return 'jira_error';
}

const ERROR_KEY = /^[A-Za-z0-9_.-]{1,64}$/;

/** The keys of a Jira error body's `errors` object that look like field IDs (at most 10); never a message. */
export function errorKeysOf(body: unknown): string[] {
  const errors = isRecord(body) && isRecord(body.errors) ? body.errors : {};
  return Object.keys(errors).filter((k) => ERROR_KEY.test(k)).slice(0, 10);
}

/**
 * A request path as a template for logs: the query dropped, and every segment that isn't a lower-case
 * word (an ID, a key, a field ID) replaced by `{id}`. `/rest/api/3/issue/66400/transitions` →
 * `/rest/api/3/issue/{id}/transitions`.
 */
export function pathTemplate(path: string): string {
  const bare = path.split('?')[0] ?? '';
  return bare
    .split('/')
    .map((seg, i) => (seg === '' || /^[a-z]+$/.test(seg) || (i === 3 && seg === '3') ? seg : '{id}'))
    .join('/');
}

/** Calls Jira; returns the response when its status is one of `accept` (default: any 2xx), else throws. */
export async function send(t: AdminTransport, req: AdminRequest, accept: readonly number[] = []): Promise<AdminResponse> {
  let res: AdminResponse;
  try {
    res = await t(req);
  } catch (err: unknown) {
    throw err instanceof AdminError ? err : new AdminError('jira_error', null, req.path);
  }
  if ((res.status >= 200 && res.status < 300) || accept.includes(res.status)) return res;
  throw new AdminError(codeFor(res.status), res.status, req.path, res.retryAfter, errorKeysOf(res.body));
}

export const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
export const asArray = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
export const idOf = (v: unknown): string | null => (typeof v === 'string' && v !== '' ? v : typeof v === 'number' ? String(v) : null);
const valuesOf = (body: unknown): Record<string, unknown>[] => asArray(isRecord(body) ? body.values : body).filter(isRecord);
const sameName = (a: unknown, b: string): boolean => typeof a === 'string' && a.trim().toLowerCase() === b.trim().toLowerCase();
/** An object the sample created carries the tag in its description (`SAMPLE_TAG`). */
const tagged = (o: Record<string, unknown>): boolean => typeof o.description === 'string' && o.description.includes('trodden-sample');
const q = encodeURIComponent;

/** Every object the sample creates carries this in its description, so a reinstall can recognise it. */
export const SAMPLE_TAG = 'Created by Trodden for its sample workspace (trodden-sample). Fictional data.';
const CF = 'com.atlassian.jira.plugin.system.customfieldtypes:';

// ---- project ----------------------------------------------------------------------------------------

/** The first key Jira reports as free (`GET /project/{key}` 404), or `null` when all are taken. */
export async function findFreeKey(t: AdminTransport, candidates: readonly string[]): Promise<string | null> {
  for (const key of candidates) {
    const res = await send(t, { method: 'GET', path: `/rest/api/3/project/${q(key)}` }, [404]);
    if (res.status === 404) return key;
  }
  return null;
}

export const sampleProjectName = (key: string): string => `Trodden sample: refunds (${key})`;
export const SAMPLE_PROJECT_QUERY = 'Trodden sample';

/** A company-managed business project, led by the clicking admin (M0-02 S1). */
export async function createProject(t: AdminTransport, key: string, leadAccountId: string): Promise<string> {
  const res = await send(t, {
    method: 'POST',
    path: '/rest/api/3/project',
    body: {
      key,
      name: sampleProjectName(key),
      projectTypeKey: 'business',
      projectTemplateKey: 'com.atlassian.jira-core-project-templates:jira-core-simplified-task-tracking',
      leadAccountId,
      description: SAMPLE_TAG,
    },
  });
  const id = isRecord(res.body) ? idOf(res.body.id) : null;
  if (id === null) throw new AdminError('bad_response', res.status, '/rest/api/3/project');
  return id;
}

export async function setProjectProperty(t: AdminTransport, projectId: string, key: string, value: unknown): Promise<void> {
  await send(t, { method: 'PUT', path: `/rest/api/3/project/${q(projectId)}/properties/${q(key)}`, body: value });
}

/** The property value, or `null` when the project or the property is gone. */
export async function getProjectProperty(t: AdminTransport, projectId: string, key: string): Promise<unknown> {
  const res = await send(t, { method: 'GET', path: `/rest/api/3/project/${q(projectId)}/properties/${q(key)}` }, [404]);
  return res.status === 404 || !isRecord(res.body) ? null : (res.body.value ?? null);
}

export interface TaggedProject {
  readonly projectId: string;
  readonly key: string;
  readonly property: unknown;
}

/** Projects named like a sample that carry the `property` tag: a previous install's samples. */
export async function findTaggedProjects(t: AdminTransport, property: string): Promise<TaggedProject[]> {
  const res = await send(t, { method: 'GET', path: `/rest/api/3/project/search?query=${q(SAMPLE_PROJECT_QUERY)}&maxResults=50&properties=${q(property)}` });
  const out: TaggedProject[] = [];
  for (const p of valuesOf(res.body)) {
    const projectId = idOf(p.id);
    const key = typeof p.key === 'string' ? p.key : null;
    if (projectId === null || key === null || p.name !== sampleProjectName(key)) continue;
    const listed = isRecord(p.properties) ? p.properties[property] : undefined;
    const value = listed !== undefined ? listed : await getProjectProperty(t, projectId, property);
    if (value !== null && value !== undefined) out.push({ projectId, key, property: value });
  }
  return out;
}

// ---- fields -------------------------------------------------------------------------------------------

export interface FieldSpec {
  readonly name: string;
  readonly kind: 'number' | 'select';
  readonly options: readonly string[];
}

export interface EnsuredField {
  readonly id: string;
  readonly options: Record<string, string>;
  readonly created: boolean;
}

/** A tagged field of the same name and type left by an earlier sample (never one a sample removed). */
async function findField(t: AdminTransport, spec: FieldSpec, exclude: ReadonlySet<string>): Promise<string | null> {
  const type = CF + (spec.kind === 'number' ? 'float' : 'select');
  const res = await send(t, { method: 'GET', path: `/rest/api/3/field/search?type=custom&query=${q(spec.name)}&maxResults=50` });
  const hit = valuesOf(res.body).find((f) => {
    const id = idOf(f.id);
    const custom = isRecord(f.schema) ? f.schema.custom : null;
    return id !== null && !exclude.has(id) && sameName(f.name, spec.name) && custom === type && typeof f.description === 'string' && f.description.includes('trodden-sample');
  });
  return hit === undefined ? null : idOf(hit.id);
}

async function createField(t: AdminTransport, spec: FieldSpec): Promise<string> {
  const number = spec.kind === 'number';
  const res = await send(t, {
    method: 'POST',
    path: '/rest/api/3/field',
    body: { name: spec.name, description: SAMPLE_TAG, type: CF + (number ? 'float' : 'select'), searcherKey: CF + (number ? 'exactnumber' : 'multiselectsearcher') },
  });
  const id = isRecord(res.body) ? idOf(res.body.id) : null;
  if (id === null) throw new AdminError('bad_response', res.status, '/rest/api/3/field');
  return id;
}

/** Option value → ID on the field's default context, adding the missing options. */
async function ensureOptions(t: AdminTransport, fieldId: string, wanted: readonly string[]): Promise<Record<string, string>> {
  const ctx = await send(t, { method: 'GET', path: `/rest/api/3/field/${q(fieldId)}/context` });
  const contextId = idOf(valuesOf(ctx.body)[0]?.id);
  if (contextId === null) throw new AdminError('bad_response', ctx.status, `/rest/api/3/field/${fieldId}/context`);
  const path = `/rest/api/3/field/${q(fieldId)}/context/${q(contextId)}/option`;
  const options: Record<string, string> = {};
  const existing = await send(t, { method: 'GET', path }, [404]);
  for (const o of valuesOf(existing.body)) if (typeof o.value === 'string' && idOf(o.id) !== null) options[o.value] = idOf(o.id) as string;
  const missing = wanted.filter((w) => options[w] === undefined);
  if (missing.length > 0) {
    const made = await send(t, { method: 'POST', path, body: { options: missing.map((value) => ({ value })) } });
    for (const o of asArray(isRecord(made.body) ? made.body.options : null).filter(isRecord)) {
      if (typeof o.value === 'string' && idOf(o.id) !== null) options[o.value] = idOf(o.id) as string;
    }
  }
  if (wanted.some((w) => options[w] === undefined)) throw new AdminError('bad_response', null, path);
  return options;
}

/** A global custom field (M0-02 S2), reused when a tagged one exists; options ensured for selects. */
export async function ensureField(t: AdminTransport, spec: FieldSpec, exclude: ReadonlySet<string> = new Set()): Promise<EnsuredField> {
  const found = await findField(t, spec, exclude);
  const id = found ?? (await createField(t, spec));
  const options = spec.kind === 'select' ? await ensureOptions(t, id, spec.options) : {};
  return { id, options, created: found === null };
}

// ---- screens and work types ---------------------------------------------------------------------------

export interface ProjectSchemes {
  readonly issueTypeScreenSchemeId: string | null;
  readonly screenSchemeIds: string[];
  readonly screenIds: string[];
}

const ownedBy = (name: unknown, key: string): boolean => typeof name === 'string' && name.startsWith(`${key}:`);

/** The project's own screen schemes and screens (M0-02 S3): named `<KEY>: …` by the template. */
export async function projectScreens(t: AdminTransport, projectId: string, key: string): Promise<ProjectSchemes> {
  const itss = await send(t, { method: 'GET', path: `/rest/api/3/issuetypescreenscheme/project?projectId=${q(projectId)}` });
  const scheme = valuesOf(itss.body)[0]?.issueTypeScreenScheme;
  const itssId = isRecord(scheme) ? idOf(scheme.id) : null;
  if (itssId === null) throw new AdminError('bad_response', itss.status, '/rest/api/3/issuetypescreenscheme/project');
  const map = await send(t, { method: 'GET', path: `/rest/api/3/issuetypescreenscheme/mapping?issueTypeScreenSchemeId=${q(itssId)}` });
  const ssIds = [...new Set(valuesOf(map.body).map((m) => idOf(m.screenSchemeId)).filter((x): x is string => x !== null))];
  const ss = await send(t, { method: 'GET', path: `/rest/api/3/screenscheme?${ssIds.map((i) => `id=${q(i)}`).join('&')}` });
  const screenIds = new Set<string>();
  const ownSchemes: string[] = [];
  for (const s of valuesOf(ss.body)) {
    if (ownedBy(s.name, key) && idOf(s.id) !== null) ownSchemes.push(idOf(s.id) as string);
    for (const id of Object.values(isRecord(s.screens) ? s.screens : {})) if (idOf(id) !== null) screenIds.add(idOf(id) as string);
  }
  const own = isRecord(scheme) && ownedBy(scheme.name, key);
  return { issueTypeScreenSchemeId: own ? itssId : null, screenSchemeIds: ownSchemes, screenIds: [...screenIds] };
}

/** Adds the fields to the first tab of each screen; a field already there is fine (resume). */
export async function addFieldsToScreens(t: AdminTransport, screenIds: readonly string[], fieldIds: readonly string[]): Promise<void> {
  for (const screen of screenIds) {
    const tabs = await send(t, { method: 'GET', path: `/rest/api/3/screens/${q(screen)}/tabs` });
    const tab = idOf(asArray(tabs.body).filter(isRecord)[0]?.id);
    if (tab === null) throw new AdminError('bad_response', tabs.status, `/rest/api/3/screens/${screen}/tabs`);
    const present = await send(t, { method: 'GET', path: `/rest/api/3/screens/${q(screen)}/tabs/${q(tab)}/fields` });
    const have = new Set(asArray(present.body).filter(isRecord).map((f) => idOf(f.id)));
    for (const fieldId of fieldIds) {
      if (!have.has(fieldId)) await send(t, { method: 'POST', path: `/rest/api/3/screens/${q(screen)}/tabs/${q(tab)}/fields`, body: { fieldId } });
    }
  }
}

export interface EnsuredIssueType {
  readonly id: string;
  readonly created: boolean;
}

/** A standard work type by name, reused when it exists (a second POST is 409, M0-02). */
export async function ensureIssueType(t: AdminTransport, name: string): Promise<EnsuredIssueType> {
  const all = await send(t, { method: 'GET', path: '/rest/api/3/issuetype' });
  const hit = asArray(all.body)
    .filter(isRecord)
    .find((it) => sameName(it.name, name) && it.subtask !== true && !isRecord(it.scope));
  const existing = hit === undefined ? null : idOf(hit.id);
  if (existing !== null) return { id: existing, created: false };
  const res = await send(t, { method: 'POST', path: '/rest/api/3/issuetype', body: { name, description: SAMPLE_TAG, type: 'standard' } });
  const id = isRecord(res.body) ? idOf(res.body.id) : null;
  if (id === null) throw new AdminError('bad_response', res.status, '/rest/api/3/issuetype');
  return { id, created: true };
}

export interface ProjectIssueTypeScheme {
  readonly schemeId: string;
  readonly defaultIssueTypeId: string;
  readonly own: boolean;
}

/** Adds the work type to the project's issue type scheme (M0-02 S4); returns the scheme's default (Task). */
export async function addIssueTypeToProject(t: AdminTransport, projectId: string, key: string, issueTypeId: string): Promise<ProjectIssueTypeScheme> {
  const res = await send(t, { method: 'GET', path: `/rest/api/3/issuetypescheme/project?projectId=${q(projectId)}` });
  const scheme = valuesOf(res.body)[0]?.issueTypeScheme;
  const schemeId = isRecord(scheme) ? idOf(scheme.id) : null;
  const defaultIssueTypeId = isRecord(scheme) ? idOf(scheme.defaultIssueTypeId) : null;
  if (schemeId === null || defaultIssueTypeId === null) throw new AdminError('bad_response', res.status, '/rest/api/3/issuetypescheme/project');
  const mapping = await send(t, { method: 'GET', path: `/rest/api/3/issuetypescheme/mapping?issueTypeSchemeId=${q(schemeId)}` });
  const present = valuesOf(mapping.body).some((m) => idOf(m.issueTypeId) === issueTypeId);
  if (!present) await send(t, { method: 'PUT', path: `/rest/api/3/issuetypescheme/${q(schemeId)}/issuetype`, body: { issueTypeIds: [issueTypeId] } });
  return { schemeId, defaultIssueTypeId, own: isRecord(scheme) && ownedBy(scheme.name, key) };
}

// ---- statuses, workflow, scheme -------------------------------------------------------------------------

export interface StatusSpec {
  readonly name: string;
  readonly category: 'TODO' | 'IN_PROGRESS' | 'DONE';
}

export interface EnsuredStatus {
  readonly id: string;
  /** The name Jira stores: the spec's name, or with a ` (<KEY>)` suffix when another status had it. */
  readonly name: string;
  readonly category: string;
  readonly created: boolean;
}

/** Which statuses the sample may reuse, and the suffix for a name another status already holds. */
export interface StatusOwnership {
  /** IDs of the statuses this sample recorded as created (its SQL objects): the only ones it reuses. */
  readonly owned: ReadonlySet<string>;
  /** The project key: "REQ IN" becomes "REQ IN (TROD)" when a status the sample doesn't own has the name. */
  readonly suffix: string;
}

export type StatusNameErrorCode = 'reserved_status_name' | 'status_taken' | 'foreign_status';

/** The sample refused a status name or ID: it never takes over, renames or deletes a status it didn't create. */
export class StatusNameError extends Error {
  constructor(
    readonly code: StatusNameErrorCode,
    readonly statusName: string,
  ) {
    super(`Sample status "${statusName}": ${code}`);
    this.name = 'StatusNameError';
  }
}

interface FoundStatus {
  readonly id: string;
  readonly name: string;
  readonly category: string | null;
}

async function statusNamed(t: AdminTransport, name: string): Promise<FoundStatus | null> {
  const res = await send(t, { method: 'GET', path: `/rest/api/3/statuses/search?searchString=${q(name)}&maxResults=50` });
  const hit = valuesOf(res.body).find((v) => sameName(v.name, name));
  const id = hit === undefined ? null : idOf(hit.id);
  if (hit === undefined || id === null) return null;
  return { id, name: typeof hit.name === 'string' ? hit.name : name, category: typeof hit.statusCategory === 'string' ? hit.statusCategory : null };
}

/** A status this sample owns (reused as Jira stores it), or the free name to create it under. */
async function planStatus(t: AdminTransport, spec: StatusSpec, own: StatusOwnership): Promise<EnsuredStatus | string> {
  for (const name of [spec.name, `${spec.name} (${own.suffix})`]) {
    const hit = await statusNamed(t, name);
    if (hit === null) return name;
    if (own.owned.has(hit.id)) return { id: hit.id, name: hit.name, category: hit.category ?? spec.category, created: false };
  }
  throw new StatusNameError('status_taken', spec.name);
}

/**
 * Global statuses (project scope is 400 on business projects, M0-02 A1). A reserved name (New, Closed …)
 * is refused. A status of the same name is reused only when this sample created it (`own.owned`);
 * otherwise the status is created under a `(<KEY>)` suffix, or the call fails with `status_taken`.
 * A status Trodden didn't create is never returned, so it can never reach a write or the teardown list.
 */
export async function ensureStatuses(t: AdminTransport, specs: readonly StatusSpec[], own: StatusOwnership): Promise<EnsuredStatus[]> {
  const reserved = specs.find((s) => isReservedStatusName(s.name));
  if (reserved !== undefined) throw new StatusNameError('reserved_status_name', reserved.name);
  const plans = await Promise.all(specs.map((s) => planStatus(t, s, own)));
  const toCreate = specs.flatMap((s, i) => (typeof plans[i] === 'string' ? [{ name: plans[i], statusCategory: s.category, description: SAMPLE_TAG }] : []));
  const made = new Map<string, EnsuredStatus>();
  if (toCreate.length > 0) {
    const res = await send(t, { method: 'POST', path: '/rest/api/3/statuses', body: { scope: { type: 'GLOBAL' }, statuses: toCreate } });
    for (const v of asArray(res.body).filter(isRecord)) {
      if (typeof v.name === 'string' && idOf(v.id) !== null) made.set(v.name.toLowerCase(), { id: idOf(v.id) as string, name: v.name, category: typeof v.statusCategory === 'string' ? v.statusCategory : 'IN_PROGRESS', created: true });
    }
  }
  return plans.map((p) => {
    const hit = typeof p === 'string' ? made.get(p.toLowerCase()) : p;
    if (hit === undefined) throw new AdminError('bad_response', null, '/rest/api/3/statuses');
    return hit;
  });
}

/** The ID of the "Done" resolution (or the first one), set by the transition into Done. */
export async function doneResolutionId(t: AdminTransport): Promise<string | null> {
  const res = await send(t, { method: 'GET', path: '/rest/api/3/resolution' });
  const all = asArray(res.body).filter(isRecord);
  const hit = all.find((r) => sameName(r.name, 'Done')) ?? all[0];
  return hit === undefined ? null : idOf(hit.id);
}

export interface WorkflowStatus {
  readonly id: string;
  /** The name Jira stores for this status (`EnsuredStatus.name`), never a wanted name. */
  readonly name: string;
  /** Created by this sample or recorded as its own. A status that is not is never written. */
  readonly owned: boolean;
  readonly category: string;
  /** The ID sent for the global transition into this status. Seeding never relies on it: it looks transitions up by target status (ADR-0021, 2026-12-22). */
  readonly transitionId: string;
  readonly resolves: boolean;
}

export interface EnsuredWorkflow {
  readonly id: string;
  /** The name it has in Jira: the wanted name, or `<name> 2` … when that one is taken (ADR-0021, 2026-12-22). */
  readonly name: string;
  readonly created: boolean;
}

/** Names tried in order for the sample's workflow and scheme: `<name>`, `<name> 2` … `<name> 9`. */
export const MAX_NAME_TRIES = 9;
export const nameTry = (name: string, n: number): string => (n === 1 ? name : `${name} ${n}`);

/** The status IDs a workflow from `workflows/search` uses (`statuses[].statusReference`, IDs in the recorded T1 shape). */
function workflowStatusIds(w: Record<string, unknown>): Set<string> {
  return new Set(asArray(w.statuses).filter(isRecord).map((s) => idOf(s.statusReference)).filter((id): id is string => id !== null));
}

const sameSet = (a: ReadonlySet<string>, b: ReadonlySet<string>): boolean => a.size === b.size && [...a].every((x) => b.has(x));

/**
 * The workflow create payload. Its top-level `statuses[]` is an upsert in Jira: an entry with an `id`
 * overwrites that global status's name, category and description (A2 recordings: the description set
 * in A1 comes back `""`; asApp runs 1-3: a different name on an existing ID is a rename, refused only
 * because the name was taken). `name` and `statusCategory` are required (OpenAPI WorkflowStatusUpdate),
 * so an ID cannot go alone: only statuses the sample owns are sent, each exactly as Jira stores it,
 * with the sample tag kept in its description. A status the sample doesn't own stops the call.
 */
function workflowBody(name: string, statuses: readonly WorkflowStatus[], resolutionId: string | null): unknown {
  const foreign = statuses.find((s) => !s.owned);
  if (foreign !== undefined) throw new StatusNameError('foreign_status', foreign.name);
  const ref = (i: number): string => `s${i}`;
  const transitions = [
    { id: '1', name: 'Create', type: 'INITIAL', toStatusReference: ref(0), links: [], actions: [], validators: [], triggers: [], properties: {} },
    ...statuses.map((s, i) => ({
      id: s.transitionId,
      name: s.name,
      type: 'GLOBAL',
      toStatusReference: ref(i),
      links: [],
      validators: [],
      triggers: [],
      properties: {},
      actions: s.resolves && resolutionId !== null ? [{ ruleKey: 'system:update-field', parameters: { field: 'resolution', value: resolutionId } }] : [],
    })),
  ];
  return {
    scope: { type: 'GLOBAL' },
    statuses: statuses.map((s, i) => ({ id: s.id, statusReference: ref(i), name: s.name, statusCategory: s.category, description: SAMPLE_TAG })),
    workflows: [{ name, description: SAMPLE_TAG, statuses: statuses.map((_, i) => ({ statusReference: ref(i), properties: {} })), transitions }],
  };
}

/**
 * The sample workflow (M0-02 A2): global transitions, the one into Done sets the resolution. A
 * same-name workflow is reused only when it carries the sample tag **and** uses exactly the ensured
 * statuses (ADR-0021, 2026-12-22). A leftover from an earlier install on other statuses, or one Trodden
 * didn't create, is left alone, and the next free name (`<name> 2` …) is created instead. Seeding by a
 * reused workflow on other statuses had no transition into the sample's statuses (live, one-atlas-twia).
 * The recorded search shape lists statuses but not transitions, so the statuses are what is compared.
 */
export async function ensureWorkflow(t: AdminTransport, name: string, statuses: readonly WorkflowStatus[], resolutionId: string | null): Promise<EnsuredWorkflow> {
  const found = await send(t, { method: 'GET', path: `/rest/api/3/workflows/search?queryString=${q(name)}&maxResults=50` });
  const values = valuesOf(found.body);
  const want = new Set(statuses.map((s) => s.id));
  for (let n = 1; n <= MAX_NAME_TRIES; n++) {
    const candidate = nameTry(name, n);
    const hit = values.find((w) => sameName(w.name, candidate));
    if (hit === undefined) return createWorkflow(t, candidate, statuses, resolutionId);
    const id = idOf(hit.id);
    if (id !== null && tagged(hit) && sameSet(workflowStatusIds(hit), want)) return { id, name: candidate, created: false };
  }
  throw new AdminError('foreign_workflow', null, '/rest/api/3/workflows/search');
}

async function createWorkflow(t: AdminTransport, name: string, statuses: readonly WorkflowStatus[], resolutionId: string | null): Promise<EnsuredWorkflow> {
  const res = await send(t, { method: 'POST', path: '/rest/api/3/workflows/create', body: workflowBody(name, statuses, resolutionId) });
  const made = asArray(isRecord(res.body) ? res.body.workflows : null).filter(isRecord)[0];
  const id = made === undefined ? null : idOf(made.id);
  if (id === null) throw new AdminError('bad_response', res.status, '/rest/api/3/workflows/create');
  return { id, name, created: true };
}

/** Every workflow scheme on the site (paged list, at most 20 pages of 50). */
export async function listWorkflowSchemes(t: AdminTransport): Promise<Record<string, unknown>[]> {
  const out: Record<string, unknown>[] = [];
  for (let startAt = 0, page = 0; page < 20; page++) {
    const res = await send(t, { method: 'GET', path: `/rest/api/3/workflowscheme?startAt=${startAt}&maxResults=50` });
    const values = valuesOf(res.body);
    out.push(...values);
    if (!isRecord(res.body) || res.body.isLast !== false || values.length === 0) break;
    startAt += values.length;
  }
  return out;
}

/** A scheme that maps the work type (and its default) to exactly `workflowName`. */
function mapsTo(s: Record<string, unknown>, workflowName: string, issueTypeId: string): boolean {
  const mapped = isRecord(s.issueTypeMappings) ? s.issueTypeMappings[issueTypeId] : undefined;
  return s.defaultWorkflow === workflowName && (mapped === undefined || mapped === workflowName);
}

/**
 * A workflow scheme by exact name, reused only when tagged and mapped to `workflowName`; otherwise the
 * next free name is created (M0-02 A3; a second POST of a name is 400). So the project is always
 * assigned a scheme whose workflow uses the ensured statuses; `assignWorkflowScheme` reads it back.
 */
export async function ensureWorkflowScheme(t: AdminTransport, name: string, workflowName: string, issueTypeId: string): Promise<{ id: string; name: string; created: boolean }> {
  const all = await listWorkflowSchemes(t);
  for (let n = 1; n <= MAX_NAME_TRIES; n++) {
    const candidate = nameTry(name, n);
    const hit = all.find((s) => sameName(s.name, candidate));
    const id = hit === undefined ? null : idOf(hit.id);
    if (hit !== undefined && id !== null && tagged(hit) && mapsTo(hit, workflowName, issueTypeId)) return { id, name: candidate, created: false };
    if (hit !== undefined) continue;
    const res = await send(t, {
      method: 'POST',
      path: '/rest/api/3/workflowscheme',
      body: { name: candidate, description: SAMPLE_TAG, defaultWorkflow: workflowName, issueTypeMappings: { [issueTypeId]: workflowName } },
    });
    const made = isRecord(res.body) ? idOf(res.body.id) : null;
    if (made === null) throw new AdminError('bad_response', res.status, '/rest/api/3/workflowscheme');
    return { id: made, name: candidate, created: true };
  }
  throw new AdminError('foreign_workflow', null, '/rest/api/3/workflowscheme');
}

/** Whether a workflow with this ID exists and carries the sample tag (Remove reads before it deletes). */
export async function isTaggedWorkflow(t: AdminTransport, id: string): Promise<boolean | null> {
  const res = await send(t, { method: 'GET', path: `/rest/api/3/workflows/search?queryString=${q(SAMPLE_WORKFLOW_QUERY)}&maxResults=50` });
  const hit = valuesOf(res.body).find((w) => idOf(w.id) === id);
  return hit === undefined ? null : tagged(hit);
}

/** Whether a workflow scheme with this ID exists and carries the sample tag; `null` when it is gone. */
export async function isTaggedWorkflowScheme(t: AdminTransport, id: string): Promise<boolean | null> {
  const hit = (await listWorkflowSchemes(t)).find((s) => idOf(s.id) === id);
  return hit === undefined ? null : tagged(hit);
}

/** Every sample workflow name starts with this (`workflowNameFor` in handlers/sample/schema.ts). */
export const SAMPLE_WORKFLOW_QUERY = 'Trodden sample workflow';

/**
 * Assigns the scheme (M0-02 A4) and reads the assignment back: the PUT answers 204 even without a
 * scheme ID (BL-01 7653265516), so success is only what the read-back shows.
 */
export async function assignWorkflowScheme(t: AdminTransport, projectId: string, schemeId: string): Promise<void> {
  if (!/^[0-9]{1,18}$/.test(schemeId)) throw new AdminError('bad_response', null, '/rest/api/3/workflowscheme/project');
  const path = `/rest/api/3/workflowscheme/project?projectId=${q(projectId)}`;
  const current = await send(t, { method: 'GET', path });
  const assigned = (body: unknown): string | null => {
    const first = valuesOf(body)[0];
    return isRecord(first) && isRecord(first.workflowScheme) ? idOf(first.workflowScheme.id) : null;
  };
  if (assigned(current.body) === schemeId) return;
  await send(t, { method: 'PUT', path: '/rest/api/3/workflowscheme/project', body: { projectId, workflowSchemeId: schemeId } });
  const after = await send(t, { method: 'GET', path });
  if (assigned(after.body) !== schemeId) throw new AdminError('jira_error', after.status, '/rest/api/3/workflowscheme/project');
}

// ---- the loader's project admin role (ADR-0030) ------------------------------------------------------

export type AdminGrant = 'added' | 'already' | 'no_role';

const ROLE_ID = /^[0-9]{1,18}$/;

/** Role IDs the project's permission scheme grants ADMINISTER_PROJECTS (other holder types are ignored). */
async function adminRoleIds(t: AdminTransport, projectId: string): Promise<string[]> {
  const res = await send(t, { method: 'GET', path: `/rest/api/3/project/${q(projectId)}/permissionscheme?expand=permissions` });
  const grants = asArray(isRecord(res.body) ? res.body.permissions : null).filter(isRecord).filter((g) => g.permission === 'ADMINISTER_PROJECTS');
  const holders = grants.map((g) => (isRecord(g.holder) ? g.holder : {}));
  const roleIds = holders.filter((h) => h.type === 'projectRole').map((h) => idOf(h.value ?? h.parameter));
  return roleIds.filter((id): id is string => id !== null && ROLE_ID.test(id));
}

/** Project roles a person can hold: Connect/app roles (`excludeConnectAddons`) and guest roles left out. */
async function humanRoleIds(t: AdminTransport, projectId: string): Promise<Set<string>> {
  const res = await send(t, { method: 'GET', path: `/rest/api/3/project/${q(projectId)}/roledetails?excludeConnectAddons=true` });
  const roles = asArray(res.body).filter(isRecord).filter((r) => r.type !== 'GUEST_ROLE');
  return new Set(roles.map((r) => idOf(r.id)).filter((id): id is string => id !== null));
}

/**
 * Makes `accountId` a project admin of the sample project (ADR-0030): the lowest-ID human project role
 * that the project's permission scheme grants ADMINISTER_PROJECTS, by ID. Reads before it writes, so a
 * rerun adds nothing twice. Scopes: `read:jira-work` (reads), `manage:jira-configuration` (the POST).
 */
export async function ensureProjectAdmin(t: AdminTransport, projectId: string, accountId: string): Promise<AdminGrant> {
  const granted = await adminRoleIds(t, projectId);
  if (granted.length === 0) return 'no_role';
  const human = await humanRoleIds(t, projectId);
  const roleId = [...new Set(granted)].filter((id) => human.has(id)).sort((a, b) => Number(a) - Number(b))[0];
  if (roleId === undefined) return 'no_role';
  const path = `/rest/api/3/project/${q(projectId)}/role/${q(roleId)}`;
  const role = await send(t, { method: 'GET', path });
  const actors = asArray(isRecord(role.body) ? role.body.actors : null).filter(isRecord);
  if (actors.some((a) => isRecord(a.actorUser) && a.actorUser.accountId === accountId)) return 'already';
  await send(t, { method: 'POST', path, body: { user: [accountId] } });
  return 'added';
}
