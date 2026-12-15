/**
 * The load project for the points and load test (M3-11, ADR-0020). Not part of the app: a dev-only
 * script that seeds, through Jira REST with basic auth, a tagged project of resolved refund cases
 * drawn from the M2-04 ground truth with seeded noise, on the dev site only.
 *
 * - **Site guard:** the base URL comes only from `FORGE_DEV_SITE` (an `*.atlassian.net` host). There
 *   is no flag to point it anywhere else.
 * - **Credentials:** `FORGE_EMAIL` and `FORGE_API_TOKEN` are read from the environment and only ever
 *   placed in the `Authorization` header. Every output line passes a redactor; errors carry the
 *   method, the path without its query and the status, never a body or a header.
 * - **Resumable:** each issue is created with its label and its `trodden.load` property `{ index }`
 *   in one call, so an issue never exists untagged. A rerun lists the tagged issues, skips the
 *   complete ones, finishes an interrupted one from its changelog, and creates only missing indexes.
 * - **Remove:** deletes only projects named `Trodden load test (KEY)` that carry the `trodden.load`
 *   property and not the sample's `trodden.sample` property.
 */
import { prng, refundGroundTruth, type AccountType, type SampleStep } from '../../../src/domain/sample/refund-ground-truth';
import { parseSampleProperty, TRANSITION_IDS, type SampleSchema } from '../../../src/domain/sample/schema';

export const LOAD_TAG = 'trodden-load';
export const LOAD_PROPERTY = 'trodden.load';
export const SAMPLE_PROPERTY = 'trodden.sample';
export const LOAD_SEED = 20261214;
/** Share of load cases that get one noise edit (skip / reorder / extra rework). */
export const NOISE_RATE = 0.1;
export const DEFAULT_COUNT = 500;
export const MAX_COUNT = 1000;
export const LOAD_DESCRIPTION = 'Created by Trodden for its points and load test (trodden-load). Fictional data. Remove with scripts/load/seed-load-project.mjs --remove.';
export const loadProjectName = (key: string): string => `Trodden load test (${key})`;
export const LOAD_KEYS = ['TRODLOAD', ...Array.from({ length: 8 }, (_, i) => `TRODLOAD${i + 2}`)];

// ---- the cases ---------------------------------------------------------------------------------------

export type NoiseKind = 'none' | 'skip' | 'reorder' | 'rework';

export interface LoadCase {
  readonly index: number;
  readonly amount: number;
  readonly accountType: AccountType;
  readonly noise: NoiseKind;
  /** Ordered steps, starting at `received` (the creation status) and ending at `done`. */
  readonly steps: readonly SampleStep[];
}

const hasRepeat = (steps: readonly SampleStep[]): boolean => steps.some((s, i) => i > 0 && steps[i - 1]?.activity === s.activity);

function withNoise(steps: readonly SampleStep[], kind: NoiseKind, rand: () => number): SampleStep[] {
  const out = [...steps];
  const middle = out.length - 2; // indexes 1 .. length-2: never the creation status, never the final done
  if (kind === 'skip' && middle >= 2) out.splice(1 + Math.floor(rand() * middle), 1);
  if (kind === 'reorder' && middle >= 2) {
    const k = 1 + Math.floor(rand() * (middle - 1));
    [out[k], out[k + 1]] = [out[k + 1] as SampleStep, out[k] as SampleStep];
  }
  if (kind === 'rework') out.push({ activity: 'check', team: 'Support' }, { activity: 'issueRefund', team: 'Finance' }, { activity: 'done', team: 'Finance' });
  return out;
}

/** Case `index` of the load project: ground-truth case `index mod 50`, with seeded noise. */
export function loadCase(index: number, truth = refundGroundTruth()): LoadCase {
  const base = truth[index % truth.length];
  if (base === undefined) throw new Error('empty ground truth');
  const rand = prng(LOAD_SEED + index);
  const kinds: NoiseKind[] = ['skip', 'reorder', 'rework'];
  const picked: NoiseKind = rand() < NOISE_RATE ? (kinds[Math.floor(rand() * kinds.length)] ?? 'none') : 'none';
  const noisy = withNoise(base.steps, picked, rand);
  const ok = noisy.length >= 2 && noisy.at(-1)?.activity === 'done' && !hasRepeat(noisy);
  return { index, amount: base.amount, accountType: base.accountType, noise: ok ? picked : 'none', steps: ok ? noisy : base.steps };
}

export function loadPlan(count: number): LoadCase[] {
  const truth = refundGroundTruth();
  return Array.from({ length: count }, (_, i) => loadCase(i, truth));
}

// ---- environment and output -------------------------------------------------------------------------

export interface SeedEnv {
  readonly site: string;
  readonly email: string;
  readonly token: string;
}

const SITE = /^[a-z0-9][a-z0-9-]{0,62}\.atlassian\.net$/;

/** The dev site and credentials from the environment, or what is missing/invalid (names only). */
export function readEnv(env: Readonly<Record<string, string | undefined>>): { ok: SeedEnv } | { problems: string[] } {
  const site = (env.FORGE_DEV_SITE ?? '').trim().replace(/^https?:\/\//, '').replace(/\/+$/, '').toLowerCase();
  const email = env.FORGE_EMAIL ?? '';
  const token = env.FORGE_API_TOKEN ?? '';
  const problems: string[] = [];
  if (site === '') problems.push('FORGE_DEV_SITE is not set');
  else if (!SITE.test(site)) problems.push('FORGE_DEV_SITE is not an *.atlassian.net host');
  if (email === '') problems.push('FORGE_EMAIL is not set');
  if (token === '') problems.push('FORGE_API_TOKEN is not set');
  return problems.length > 0 ? { problems } : { ok: { site, email, token } };
}

/** Replaces every secret (and the basic-auth value built from them) in a line of output. */
export function redactor(secrets: readonly string[]): (line: string) => string {
  const all = secrets.filter((s) => s.length >= 4);
  if (secrets.length >= 2 && secrets[0] && secrets[1]) all.push(Buffer.from(`${secrets[0]}:${secrets[1]}`).toString('base64'));
  return (line) => all.reduce((out, s) => out.split(s).join('***'), line);
}

// ---- Jira REST ---------------------------------------------------------------------------------------

export interface FetchResponse {
  readonly status: number;
  readonly headers: { get(name: string): string | null };
  text(): Promise<string>;
}
export type Fetch = (url: string, init: { method: string; headers: Record<string, string>; body?: string; signal?: AbortSignal }) => Promise<FetchResponse>;

export interface SeedDeps {
  readonly fetch: Fetch;
  /** One line of progress; already redacted by the caller's `out` wrapper. */
  readonly out: (line: string) => void;
  readonly sleep: (ms: number) => Promise<void>;
  readonly concurrency?: number;
  readonly timeoutMs?: number;
  /** Clock for the removal deadline; defaults to `Date.now`. */
  readonly now?: () => number;
}

export class SeedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SeedError';
  }
}

type Method = 'GET' | 'POST' | 'PUT';
type Call = (method: Method, path: string, body?: unknown, accept?: readonly number[]) => Promise<{ status: number; body: unknown }>;

const MAX_429 = 8;
const MAX_5XX = 3;

function client(env: SeedEnv, deps: SeedDeps): Call {
  const auth = `Basic ${Buffer.from(`${env.email}:${env.token}`).toString('base64')}`;
  const base = `https://${env.site}`;
  return async (method, path, body, accept = []) => {
    for (let attempt = 0, limited = 0; ; ) {
      const init = {
        method,
        // `X-Atlassian-Token: no-check`: a body-less POST (the async project delete) passes Jira's XSRF check.
        headers: { Authorization: auth, Accept: 'application/json', 'X-Atlassian-Token': 'no-check', ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        signal: AbortSignal.timeout(deps.timeoutMs ?? 30_000),
      };
      let res: FetchResponse;
      try {
        res = await deps.fetch(base + path, init);
      } catch {
        throw new SeedError(`${method} ${path.split('?')[0] ?? ''} failed (network or timeout)`);
      }
      if (res.status === 429 && limited++ < MAX_429) {
        const after = Number(res.headers.get('retry-after') ?? '5');
        await deps.sleep((Number.isFinite(after) ? Math.max(1, after) : 5) * 1000);
        continue;
      }
      if (res.status >= 500 && attempt++ < MAX_5XX) {
        await deps.sleep(500 * 2 ** attempt);
        continue;
      }
      if ((res.status < 200 || res.status >= 300) && !accept.includes(res.status)) throw new SeedError(`${method} ${path.split('?')[0] ?? ''} returned ${res.status}`);
      return { status: res.status, body: parseJson(await res.text()) };
    }
  };
}

function parseJson(text: string): unknown {
  try {
    return text === '' ? null : (JSON.parse(text) as unknown);
  } catch {
    return null;
  }
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const idOf = (v: unknown): string | null => (typeof v === 'string' && v !== '' ? v : typeof v === 'number' ? String(v) : null);
const valuesOf = (body: unknown): Record<string, unknown>[] => (Array.isArray(isRecord(body) ? body.values : body) ? ((isRecord(body) ? body.values : body) as unknown[]).filter(isRecord) : []);
const q = encodeURIComponent;

interface TaggedProject {
  readonly id: string;
  readonly key: string;
  readonly name: string;
  readonly properties: Record<string, unknown>;
}

async function projectsByQuery(call: Call, query: string): Promise<TaggedProject[]> {
  const res = await call('GET', `/rest/api/3/project/search?query=${q(query)}&maxResults=50&properties=${q(LOAD_PROPERTY)},${q(SAMPLE_PROPERTY)}`);
  const out: TaggedProject[] = [];
  for (const p of valuesOf(res.body)) {
    const id = idOf(p.id);
    if (id === null || typeof p.key !== 'string' || typeof p.name !== 'string') continue;
    out.push({ id, key: p.key, name: p.name, properties: isRecord(p.properties) ? p.properties : {} });
  }
  return out;
}

function isLoadProject(p: TaggedProject): boolean {
  const tag = p.properties[LOAD_PROPERTY];
  return p.name === loadProjectName(p.key) && isRecord(tag) && tag.tag === LOAD_TAG && p.properties[SAMPLE_PROPERTY] === undefined;
}

async function findSample(call: Call): Promise<SampleSchema> {
  for (const p of await projectsByQuery(call, 'Trodden sample')) {
    // The property is the M2-04 wrapper `{ v, projectId, projectKey, schema, objects }`, schema inside.
    const schema = parseSampleProperty(p.properties[SAMPLE_PROPERTY])?.schema ?? null;
    if (schema !== null && schema.projectId === p.id) return schema;
  }
  throw new SeedError('no sample workspace on the dev site: seed it first from the Trodden admin page, then rerun');
}

async function freeKey(call: Call): Promise<string> {
  for (const key of LOAD_KEYS) {
    const res = await call('GET', `/rest/api/3/project/${q(key)}`, undefined, [404]);
    if (res.status === 404) return key;
  }
  throw new SeedError('no free TRODLOAD key: remove old load projects with --remove');
}

async function myAccountId(call: Call): Promise<string> {
  const me = await call('GET', '/rest/api/3/myself');
  const id = isRecord(me.body) ? idOf(me.body.accountId) : null;
  if (id === null) throw new SeedError('GET /rest/api/3/myself returned no account');
  return id;
}

/**
 * Makes the person running the seeder a project admin of the load project, as M2-04 does for the
 * sample (ADR-0030): the lowest-ID human role the permission scheme grants ADMINISTER_PROJECTS.
 * Without it Trodden shows the load procedure read-only (no owner, no approve, no settings).
 */
async function ensureAdmin(call: Call, projectId: string, accountId: string): Promise<void> {
  const scheme = await call('GET', `/rest/api/3/project/${q(projectId)}/permissionscheme?expand=permissions`);
  const grants = (isRecord(scheme.body) && Array.isArray(scheme.body.permissions) ? scheme.body.permissions : []).filter(isRecord).filter((g) => g.permission === 'ADMINISTER_PROJECTS');
  const granted = new Set(grants.map((g) => (isRecord(g.holder) && g.holder.type === 'projectRole' ? idOf(g.holder.value ?? g.holder.parameter) : null)).filter((id): id is string => id !== null));
  const details = await call('GET', `/rest/api/3/project/${q(projectId)}/roledetails?excludeConnectAddons=true`);
  const human = (Array.isArray(details.body) ? details.body : []).filter(isRecord).filter((r) => r.type !== 'GUEST_ROLE').map((r) => idOf(r.id));
  const roleId = human.filter((id): id is string => id !== null && granted.has(id)).sort((a, b) => Number(a) - Number(b))[0];
  if (roleId === undefined) throw new SeedError('the load project has no project role that grants ADMINISTER_PROJECTS');
  const path = `/rest/api/3/project/${q(projectId)}/role/${q(roleId)}`;
  const role = await call('GET', path);
  const actors = (isRecord(role.body) && Array.isArray(role.body.actors) ? role.body.actors : []).filter(isRecord);
  if (!actors.some((a) => isRecord(a.actorUser) && a.actorUser.accountId === accountId)) await call('POST', path, { user: [accountId] });
}

/** The load project: the existing tagged one (resume), or a new one wired to the sample's workflow. */
async function ensureLoadProject(call: Call, schema: SampleSchema, out: (l: string) => void): Promise<TaggedProject> {
  const lead = await myAccountId(call);
  const existing = (await projectsByQuery(call, 'Trodden load test')).filter(isLoadProject);
  if (existing[0] !== undefined) {
    await ensureAdmin(call, existing[0].id, lead);
    out(`resuming load project ${existing[0].key} (${existing[0].id})`);
    return existing[0];
  }
  const key = await freeKey(call);
  const created = await call('POST', '/rest/api/3/project', {
    key,
    name: loadProjectName(key),
    projectTypeKey: 'business',
    projectTemplateKey: 'com.atlassian.jira-core-project-templates:jira-core-simplified-task-tracking',
    leadAccountId: lead,
    description: LOAD_DESCRIPTION,
  });
  const id = isRecord(created.body) ? idOf(created.body.id) : null;
  if (id === null) throw new SeedError('POST /rest/api/3/project returned no id');
  const property = { v: 1, tag: LOAD_TAG, sampleProjectId: schema.projectId, issueTypeId: schema.issueTypeId };
  await call('PUT', `/rest/api/3/project/${q(id)}/properties/${q(LOAD_PROPERTY)}`, property);
  await ensureAdmin(call, id, lead);
  out(`created load project ${key} (${id})`);
  return { id, key, name: loadProjectName(key), properties: { [LOAD_PROPERTY]: property } };
}

/** Same work type, screens and workflow as the sample, so status and transition IDs are the sample's. */
async function wireToSample(call: Call, projectId: string, schema: SampleSchema): Promise<void> {
  const its = await call('GET', `/rest/api/3/issuetypescheme/project?projectId=${q(projectId)}`);
  const scheme = valuesOf(its.body)[0]?.issueTypeScheme;
  const schemeId = isRecord(scheme) ? idOf(scheme.id) : null;
  if (schemeId === null) throw new SeedError('GET /rest/api/3/issuetypescheme/project returned no scheme');
  const mapping = await call('GET', `/rest/api/3/issuetypescheme/mapping?issueTypeSchemeId=${q(schemeId)}`);
  if (!valuesOf(mapping.body).some((m) => idOf(m.issueTypeId) === schema.issueTypeId)) {
    await call('PUT', `/rest/api/3/issuetypescheme/${q(schemeId)}/issuetype`, { issueTypeIds: [schema.issueTypeId] });
  }
  const itss = await call('GET', `/rest/api/3/issuetypescreenscheme/project?projectId=${q(schema.projectId)}`);
  const screens = valuesOf(itss.body)[0]?.issueTypeScreenScheme;
  const itssId = isRecord(screens) ? idOf(screens.id) : null;
  if (itssId === null) throw new SeedError('GET /rest/api/3/issuetypescreenscheme/project returned no scheme');
  await call('PUT', '/rest/api/3/issuetypescreenscheme/project', { issueTypeScreenSchemeId: itssId, projectId });
  await call('PUT', '/rest/api/3/workflowscheme/project', { projectId, workflowSchemeId: schema.schemeId });
}

interface Found {
  readonly issueId: string;
  readonly complete: boolean;
}

/** Tagged issues of the load project by seed index; a second issue on one index is reported. */
async function tagged(call: Call, projectId: string): Promise<{ byIndex: Map<number, Found>; duplicates: number }> {
  const byIndex = new Map<number, Found>();
  let duplicates = 0;
  let token: string | null = null;
  do {
    const res = await call('POST', '/rest/api/3/search/jql', {
      jql: `project = ${projectId} AND labels = "${LOAD_TAG}"`,
      fields: ['status'],
      properties: [LOAD_PROPERTY],
      maxResults: 100,
      ...(token === null ? {} : { nextPageToken: token }),
    });
    const body = isRecord(res.body) ? res.body : {};
    for (const issue of Array.isArray(body.issues) ? body.issues.filter(isRecord) : []) {
      const id = idOf(issue.id);
      const prop = isRecord(issue.properties) ? issue.properties[LOAD_PROPERTY] : undefined;
      const index = isRecord(prop) && typeof prop.index === 'number' ? prop.index : null;
      if (id === null || index === null) continue;
      if (byIndex.has(index)) duplicates++;
      else byIndex.set(index, { issueId: id, complete: isRecord(prop) && prop.complete === true });
    }
    token = typeof body.nextPageToken === 'string' && body.isLast !== true ? body.nextPageToken : null;
  } while (token !== null);
  return { byIndex, duplicates };
}

/** Steps already taken by an interrupted issue: the creation status plus one per status change. */
async function stepsTaken(call: Call, issueId: string): Promise<number> {
  let changes = 0;
  for (let startAt = 0; ; startAt += 100) {
    const res = await call('GET', `/rest/api/3/issue/${q(issueId)}/changelog?startAt=${startAt}&maxResults=100`);
    const body = isRecord(res.body) ? res.body : {};
    const values = valuesOf(body);
    for (const h of values) for (const item of Array.isArray(h.items) ? h.items.filter(isRecord) : []) if (item.fieldId === 'status') changes++;
    if (body.isLast !== false || values.length === 0) return 1 + changes;
  }
}

function option(field: { readonly options: Readonly<Record<string, string>> }, value: string): { id: string } {
  const id = field.options[value];
  if (id === undefined) throw new SeedError(`the sample schema has no option for a seeded value`);
  return { id };
}

async function seedCase(call: Call, project: TaggedProject, schema: SampleSchema, c: LoadCase, found: Found | undefined): Promise<'created' | 'resumed' | 'skipped'> {
  if (found?.complete === true) return 'skipped';
  let issueId = found?.issueId ?? null;
  let done = 1;
  const { amount, accountType, team } = schema.fields;
  if (issueId === null) {
    const res = await call('POST', '/rest/api/3/issue', {
      fields: {
        project: { id: project.id },
        issuetype: { id: schema.issueTypeId },
        summary: `Load case ${c.index + 1}`,
        labels: [LOAD_TAG],
        [amount.id]: c.amount,
        [accountType.id]: option(accountType, c.accountType),
        [team.id]: option(team, c.steps[0]?.team ?? 'Support'),
      },
      properties: [{ key: LOAD_PROPERTY, value: { index: c.index } }],
    });
    issueId = isRecord(res.body) ? idOf(res.body.id) : null;
    if (issueId === null) throw new SeedError('POST /rest/api/3/issue returned no id');
  } else {
    done = await stepsTaken(call, issueId);
  }
  for (const step of c.steps.slice(done)) {
    await call('PUT', `/rest/api/3/issue/${q(issueId)}`, { fields: { [team.id]: option(team, step.team) } });
    await call('POST', `/rest/api/3/issue/${q(issueId)}/transitions`, { transition: { id: TRANSITION_IDS[step.activity] } });
  }
  await call('PUT', `/rest/api/3/issue/${q(issueId)}/properties/${q(LOAD_PROPERTY)}`, { index: c.index, complete: true });
  return found === undefined ? 'created' : 'resumed';
}

export interface SeedSummary {
  readonly projectKey: string;
  readonly created: number;
  readonly resumed: number;
  readonly skipped: number;
  readonly duplicates: number;
}

/** Seeds `count` resolved cases into the load project, resuming whatever an earlier run left. */
export async function seed(count: number, env: SeedEnv, deps: SeedDeps): Promise<SeedSummary> {
  const call = client(env, deps);
  const schema = await findSample(call);
  const project = await ensureLoadProject(call, schema, deps.out);
  const { byIndex, duplicates } = await tagged(call, project.id);
  if (byIndex.size === 0) await wireToSample(call, project.id, schema);
  const plan = loadPlan(count);
  const tally = { created: 0, resumed: 0, skipped: 0 };
  let next = 0;
  let failed = false;
  // A failure stops every worker from starting another case, and the run returns only once all have
  // stopped: nothing keeps writing behind a rerun.
  const worker = async (): Promise<void> => {
    while (!failed && next < plan.length) {
      const c = plan[next++] as LoadCase;
      try {
        tally[await seedCase(call, project, schema, c, byIndex.get(c.index))]++;
      } catch (err: unknown) {
        failed = true;
        throw err;
      }
      const finished = tally.created + tally.resumed + tally.skipped;
      if (finished % 25 === 0 || finished === plan.length) deps.out(`seeded ${finished}/${plan.length}`);
    }
  };
  const settled = await Promise.allSettled(Array.from({ length: Math.max(1, deps.concurrency ?? 4) }, worker));
  const rejected = settled.find((r): r is PromiseRejectedResult => r.status === 'rejected');
  if (rejected !== undefined) throw rejected.reason;
  return { projectKey: project.key, ...tally, duplicates };
}

/** How long `--remove` waits for one project's asynchronous delete, and how often it polls. */
export const REMOVE_DEADLINE_MS = 10 * 60 * 1000;
export const REMOVE_POLL_MS = 3000;
const TASK_FAILED = ['FAILED', 'CANCEL_REQUESTED', 'CANCELLED', 'DEAD'];

/** The task ID of an async response: `id`, or the tail of `self` (`…/rest/api/3/task/<id>`). */
function taskIdOf(body: unknown): string | null {
  if (!isRecord(body)) return null;
  const self = typeof body.self === 'string' ? (/\/task\/(\d+)$/.exec(body.self)?.[1] ?? null) : null;
  return idOf(body.id) ?? self;
}

/** Polls `GET /task/{id}` until it completes, printing progress; a failed task or the deadline is an error. */
async function waitForTask(call: Call, taskId: string, key: string, deps: SeedDeps): Promise<void> {
  const now = deps.now ?? Date.now;
  const deadline = now() + REMOVE_DEADLINE_MS;
  let last = '';
  for (;;) {
    const task = (await call('GET', `/rest/api/3/task/${q(taskId)}`)).body;
    const status = isRecord(task) && typeof task.status === 'string' ? task.status : 'UNKNOWN';
    if (status === 'COMPLETE') return;
    if (TASK_FAILED.includes(status)) throw new SeedError(`removing ${key}: delete task ${taskId} ended ${status}`);
    const progress = isRecord(task) && typeof task.progress === 'number' ? `${task.progress}%` : status;
    if (progress !== last) deps.out(`removing ${key}: ${progress}`);
    last = progress;
    if (now() >= deadline) throw new SeedError(`removing ${key}: delete task ${taskId} still ${status} after ${REMOVE_DEADLINE_MS / 1000} s; rerun --remove to check`);
    await deps.sleep(REMOVE_POLL_MS);
  }
}

/**
 * Deletes one project with the asynchronous `POST /project/{id}/delete` (the synchronous DELETE timed
 * out on 521 issues, BL-01), then waits for its task. A 404 means it is already gone.
 */
async function deleteProject(call: Call, p: TaggedProject, deps: SeedDeps): Promise<void> {
  const res = await call('POST', `/rest/api/3/project/${q(p.id)}/delete`, undefined, [303, 404]);
  if (res.status === 404) return;
  const taskId = taskIdOf(res.body);
  if (taskId === null) throw new SeedError(`removing ${p.key}: the delete returned no task`);
  deps.out(`removing load project ${p.key} (${p.id}): task ${taskId}`);
  await waitForTask(call, taskId, p.key, deps);
}

/** Deletes every tagged load project; never one carrying the sample's property. */
export async function removeLoad(env: SeedEnv, deps: SeedDeps): Promise<string[]> {
  const call = client(env, deps);
  const removed: string[] = [];
  for (const p of (await projectsByQuery(call, 'Trodden load test')).filter(isLoadProject)) {
    await deleteProject(call, p, deps);
    deps.out(`removed load project ${p.key} (${p.id})`);
    removed.push(p.key);
  }
  if (removed.length === 0) deps.out('no load project found');
  return removed;
}

/** What a run would do, with no network call: the plan and which variables are set (never values). */
export function dryRun(count: number, env: Readonly<Record<string, string | undefined>>): string[] {
  const plan = loadPlan(count);
  const noise = plan.reduce<Record<string, number>>((n, c) => ({ ...n, [c.noise]: (n[c.noise] ?? 0) + 1 }), {});
  const read = readEnv(env);
  return [
    `dry run: no Jira calls`,
    `would seed ${count} resolved cases (ground truth M2-04 × ${Math.ceil(count / 50)}, seed ${LOAD_SEED}) into ${LOAD_KEYS[0]} or the next free key`,
    `noise: ${Object.entries(noise)
      .map(([k, v]) => `${k} ${v}`)
      .join(', ')}`,
    `transitions: ${plan.reduce((n, c) => n + c.steps.length - 1, 0)}`,
    ...('ok' in read ? ['environment: FORGE_DEV_SITE, FORGE_EMAIL and FORGE_API_TOKEN are set'] : read.problems.map((p) => `environment: ${p}`)),
  ];
}

export interface Args {
  readonly mode: 'seed' | 'remove' | 'dry-run';
  readonly count: number;
}

/** `--count N`, `--remove`, `--dry-run`; anything else (a site, a token) is refused. */
export function parseArgs(argv: readonly string[]): Args | { error: string } {
  let mode: Args['mode'] = 'seed';
  let count = DEFAULT_COUNT;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--remove') mode = 'remove';
    else if (a === '--dry-run') mode = 'dry-run';
    else if (a === '--count') {
      count = Number(argv[++i]);
      if (!Number.isInteger(count) || count < 1 || count > MAX_COUNT) return { error: `--count must be an integer from 1 to ${MAX_COUNT}` };
    } else return { error: 'unknown argument (usage: [--count N] [--dry-run] [--remove]; the site comes only from FORGE_DEV_SITE)' };
  }
  return { mode, count };
}
