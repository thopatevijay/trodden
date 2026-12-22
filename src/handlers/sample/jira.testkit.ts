/**
 * Test-only: a Jira site for the sample flows. Schema calls answer with M0-02's **recorded**
 * responses (`fixtures/sample-schema/*.asUser.run1.json`, plus the post-teardown lookups in
 * `T1.verify.json`); issue calls answer with the recorded A5 status codes and body shapes, kept
 * stateful (IDs, statuses, labels, properties) so a seed run can be killed and resumed. The few
 * calls M0-02 did not record are marked UNRECORDED below: they stay stateful stubs here, and their
 * real shapes were recorded on the M2-04 live run (`fixtures/sample-schema/M2-04-*.json`, replayed
 * in `src/adapters/jira/admin.test.ts`). Not imported by product code.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { AdminRequest, AdminResponse, AdminTransport } from '../../adapters/jira/admin';

interface Recorded {
  readonly method: string;
  readonly path: string;
  readonly status: number;
  readonly body: unknown;
}

function calls(file: string): Recorded[] {
  const raw = JSON.parse(readFileSync(join('fixtures/sample-schema', file), 'utf8')) as { calls?: Recorded[]; parts?: Record<string, { calls: Recorded[] }> };
  return raw.calls ?? Object.values(raw.parts ?? {}).flatMap((p) => p.calls);
}

/** The first recorded call of a step whose method and path match. */
export function recorded(file: string, method: string, path: RegExp, nth = 0): Recorded {
  const hit = calls(file).filter((c) => c.method === method && path.test(c.path))[nth];
  if (hit === undefined) throw new Error(`no recorded ${method} ${String(path)} in ${file}`);
  return hit;
}

const res = (status: number, body: unknown = null, retryAfter: number | null = null): AdminResponse => ({ status, body, retryAfter });
const rec = (r: Recorded): AdminResponse => res(r.status, structuredClone(r.body));

export interface FakeIssue {
  readonly id: string;
  readonly projectId: string;
  readonly issueTypeId: string;
  statusId: string;
  resolved: boolean;
  labels: string[];
  properties: Record<string, unknown>;
  fields: Record<string, unknown>;
  /** Every write in order: `team:<optionId>` or `status:<statusId>`. */
  log: string[];
  /** Comments posted on the issue (M3-08), oldest first, with their ADF bodies as sent. */
  comments: { id: string; body: unknown }[];
}

export interface FakeSite {
  readonly transport: AdminTransport & { calls: AdminRequest[] };
  readonly issues: Map<string, FakeIssue>;
  readonly projects: Map<string, { id: string; key: string; name: string; properties: Record<string, unknown> }>;
  readonly deleted: string[];
  /** Throws or answers instead of the next matching call (kill, 429). */
  failWhen: ((req: AdminRequest) => AdminResponse | Error | null) | null;
  /**
   * Status ID per transition ID, as the created workflow defines. A test can renumber them (a site
   * whose Jira assigned other IDs than the ones the workflow create sent, ADR-0021 2026-12-22).
   */
  transitions: Map<string, string>;
  /**
   * The app's project permissions, as `GET /mypermissions` reports them (default: all held). Without
   * TRANSITION_ISSUES the transitions list is empty and a transition POST is 400 (OpenAPI, Get transitions).
   */
  permissions: Record<string, boolean>;
  /** Status ID that resolves an issue. */
  doneStatusId: string;
  initialStatusId: string;
  /** Account IDs per `<projectId>:<roleId>` added through the project role POST (ADR-0030). */
  roleActors: Map<string, string[]>;
  /** Global statuses by ID: Jira's own (Closed is 6) plus every one created; see `statusRoutes`. */
  statuses: Map<string, FakeStatus>;
  /** Workflows by ID: every one created, plus any leftover a test puts on the site; see `workflowStore`. */
  workflows: Map<string, FakeWorkflow>;
  /** Workflow schemes created (or left over) by ID; Jira's recorded T1 schemes are listed too. */
  schemes: Map<string, FakeScheme>;
  /** Workflow scheme ID assigned per project ID (`PUT /workflowscheme/project`). */
  assigned: Map<string, string>;
}

/**
 * A workflow on the site. `transitions: null` is a workflow this run created: its transitions are
 * `site.transitions` (so a test can renumber them). A leftover carries its own transition → status map,
 * its initial status and the status that resolves.
 */
export interface FakeWorkflow {
  id: string;
  name: string;
  description: string;
  statuses: string[];
  transitions: Map<string, string> | null;
  initial?: string;
  done?: string;
}

export interface FakeScheme {
  id: string;
  name: string;
  description: string;
  defaultWorkflow: string;
  issueTypeMappings: Record<string, string>;
}

export interface FakeStatus {
  id: string;
  name: string;
  statusCategory: string;
  description: string;
}

/** A few of Jira's built-in global statuses, as a site has them before any sample. */
export const BUILT_IN_STATUSES: readonly FakeStatus[] = [
  { id: '1', name: 'Open', statusCategory: 'TODO', description: 'The work item is open and ready for the assignee to start work on it.' },
  { id: '3', name: 'In Progress', statusCategory: 'IN_PROGRESS', description: 'This work item is being actively worked on at the moment by the assignee.' },
  { id: '6', name: 'Closed', statusCategory: 'DONE', description: 'The work item is considered finished, the resolution is correct.' },
  { id: '10000', name: 'To Do', statusCategory: 'TODO', description: '' },
  { id: '10001', name: 'Done', statusCategory: 'DONE', description: '' },
  { id: '10002', name: 'New', statusCategory: 'TODO', description: '' },
];

const body = (req: AdminRequest): Record<string, unknown> => (typeof req.body === 'object' && req.body !== null ? (req.body as Record<string, unknown>) : {});

function schemaRoutes(req: AdminRequest): AdminResponse | null {
  const { method: m, path: p } = req;
  if (m === 'GET' && p.startsWith('/rest/api/3/field/search')) return rec(recorded('T1.verify.json', 'GET', /field\/search/));
  if (m === 'POST' && p === '/rest/api/3/field') {
    const name = String(body(req).name);
    const nth = name === 'Amount' ? 0 : name === 'Account type' ? 1 : 2;
    return rec(recorded('S2.asUser.run1.json', 'POST', /^\/rest\/api\/3\/field$/, nth));
  }
  const ctx = /^\/rest\/api\/3\/field\/(customfield_\d+)\/context$/.exec(p);
  if (m === 'GET' && ctx !== null) return rec(recorded('S2.asUser.run1.json', 'GET', new RegExp(`field/${ctx[1]}/context$`)));
  // UNRECORDED: GET options of a context (OpenAPI CustomFieldContextOption page): none yet.
  if (m === 'GET' && /\/context\/\d+\/option$/.test(p)) return res(200, { isLast: true, startAt: 0, maxResults: 100, total: 0, values: [] });
  if (m === 'POST' && /\/context\/\d+\/option$/.test(p)) {
    // The recorded S2 response shape and status, with the option values this request asks for.
    const r = recorded('S2.asUser.run1.json', 'POST', /context\/\d+\/option$/);
    const base = 10500 + 10 * Number(/customfield_(\d+)/.exec(p)?.[1] ?? 0) % 1000;
    const options = (body(req).options as { value: string }[]).map((o, i) => ({ disabled: false, id: String(base + i), value: o.value }));
    return res(r.status, { options });
  }
  if (m === 'GET' && p.startsWith('/rest/api/3/issuetypescreenscheme/project')) return rec(recorded('S3.asUser.run1.json', 'GET', /issuetypescreenscheme\/project/));
  if (m === 'GET' && p.startsWith('/rest/api/3/issuetypescreenscheme/mapping')) return rec(recorded('S3.asUser.run1.json', 'GET', /issuetypescreenscheme\/mapping/));
  if (m === 'GET' && p.startsWith('/rest/api/3/screenscheme?id=')) return rec(recorded('S3.asUser.run1.json', 'GET', /screenscheme\?id=/));
  if (m === 'GET' && /\/screens\/\d+\/tabs$/.test(p)) return rec(recorded('S3.asUser.run1.json', 'GET', /screens\/\d+\/tabs$/));
  // UNRECORDED: GET fields of a screen tab (OpenAPI ScreenableField[]): the new project's tab holds none of ours.
  if (m === 'GET' && /\/tabs\/\d+\/fields$/.test(p)) return res(200, [{ id: 'summary', name: 'Summary' }]);
  if (m === 'POST' && /\/tabs\/\d+\/fields$/.test(p)) return rec(recorded('S3.asUser.run1.json', 'POST', /tabs\/\d+\/fields$/));
  return null;
}

function workflowRoutes(req: AdminRequest): AdminResponse | null {
  const { method: m, path: p } = req;
  if (m === 'GET' && p === '/rest/api/3/issuetype') return rec(recorded('T1.asUser.run1.json', 'GET', /^\/rest\/api\/3\/issuetype$/));
  if (m === 'POST' && p === '/rest/api/3/issuetype') return rec(recorded('S4.asUser.run1.json', 'POST', /issuetype$/));
  if (m === 'GET' && p.startsWith('/rest/api/3/issuetypescheme/project')) return rec(recorded('S4.asUser.run1.json', 'GET', /issuetypescheme\/project/));
  // UNRECORDED: GET issue type scheme mapping (OpenAPI IssueTypeSchemeMapping page): only the default Task.
  if (m === 'GET' && p.startsWith('/rest/api/3/issuetypescheme/mapping')) return res(200, { isLast: true, startAt: 0, maxResults: 50, total: 1, values: [{ issueTypeSchemeId: '11042', issueTypeId: '10002' }] });
  if (m === 'PUT' && /issuetypescheme\/\d+\/issuetype$/.test(p)) return rec(recorded('S4.asUser.run1.json', 'PUT', /issuetypescheme/));
  if (m === 'GET' && p === '/rest/api/3/resolution') return rec(recorded('A2.asUser.run1.json', 'GET', /resolution/));
  return null;
}

/**
 * Workflows, workflow schemes and the scheme assignment, kept stateful so a leftover from an earlier
 * install can sit on the site. Answers use the recorded shapes: search as `T1.asUser.final.json` (status
 * IDs in `statuses[].statusReference`, no transitions), the workflow create as A2, the scheme list as
 * `T1.verify.json` (Jira's own schemes, plus the stored ones), the scheme create as A3 and the
 * assignment PUT as A4. UNRECORDED: the assignment GET (OpenAPI WorkflowSchemeAssociations).
 */
function workflowStore(site: FakeSite, req: AdminRequest): AdminResponse | null {
  const { method: m, path: p } = req;
  if (m === 'GET' && p.startsWith('/rest/api/3/workflows/search')) {
    const r = recorded('T1.asUser.final.json', 'GET', /workflows\/search\?queryString=TSPK/);
    const page = r.body as { values: Record<string, unknown>[]; statuses: unknown[] };
    const template = page.values[0] ?? {};
    const st = (template.statuses as Record<string, unknown>[])[0] ?? {};
    const want = decodeURIComponent(/queryString=([^&]*)/.exec(p)?.[1] ?? '').toLowerCase();
    const values = [...site.workflows.values()].filter((w) => w.name.toLowerCase().includes(want)).map((w) => ({ ...template, id: w.id, name: w.name, description: w.description, statuses: w.statuses.map((id) => ({ ...st, statusReference: id })), transitions: [] }));
    return res(r.status, { ...page, values, total: values.length });
  }
  if (m === 'POST' && p === '/rest/api/3/workflows/create') {
    const r = recorded('A2.asUser.run1.json', 'POST', /workflows\/create/);
    const b = body(req) as { statuses: { id: string; statusReference: string }[]; workflows: { name: string; description: string; statuses: { statusReference: string }[] }[] };
    const wf = b.workflows[0];
    if (wf === undefined) return res(400, null);
    if ([...site.workflows.values()].some((w) => w.name.toLowerCase() === wf.name.toLowerCase())) return res(400, { errorMessages: ['A workflow with this name already exists.'] });
    const idOfRef = new Map(b.statuses.map((x) => [x.statusReference, x.id]));
    const id = `wf-${site.workflows.size + 1}`;
    site.workflows.set(id, { id, name: wf.name, description: wf.description, statuses: wf.statuses.map((x) => idOfRef.get(x.statusReference) ?? ''), transitions: null });
    const made = structuredClone(r.body) as { workflows: Record<string, unknown>[] };
    made.workflows = made.workflows.slice(0, 1).map((w) => ({ ...w, id, name: wf.name }));
    return res(r.status, made);
  }
  if (m === 'GET' && p.startsWith('/rest/api/3/workflowscheme?')) {
    const r = rec(recorded('T1.verify.json', 'GET', /workflowscheme\?/));
    const page = r.body as { values: unknown[] };
    return res(r.status, { ...page, isLast: true, values: [...page.values, ...[...site.schemes.values()].map((x) => ({ ...x, id: Number(x.id) }))] });
  }
  if (m === 'POST' && p === '/rest/api/3/workflowscheme') {
    const r = recorded('A3.asUser.run1.json', 'POST', /workflowscheme$/);
    const b = body(req) as Omit<FakeScheme, 'id'>;
    if ([...site.schemes.values()].some((x) => x.name.toLowerCase() === b.name.toLowerCase())) return res(400, { errorMessages: ['A workflow scheme with this name already exists.'] });
    const id = String(10204 + site.schemes.size);
    site.schemes.set(id, { id, name: b.name, description: b.description, defaultWorkflow: b.defaultWorkflow, issueTypeMappings: b.issueTypeMappings });
    return res(r.status, { ...(r.body as object), id: Number(id), name: b.name, defaultWorkflow: b.defaultWorkflow, issueTypeMappings: b.issueTypeMappings });
  }
  if (m === 'PUT' && p === '/rest/api/3/workflowscheme/project') {
    const b = body(req) as { projectId: string; workflowSchemeId: string };
    site.assigned.set(String(b.projectId), String(b.workflowSchemeId));
    return rec(recorded('A4.asUser.run1.json', 'PUT', /workflowscheme\/project/));
  }
  const assoc = /^\/rest\/api\/3\/workflowscheme\/project\?projectId=(\d+)$/.exec(p);
  if (m === 'GET' && assoc !== null) return res(200, { values: [{ projectIds: [assoc[1]], workflowScheme: { id: Number(site.assigned.get(assoc[1] ?? '') ?? 10000) } }] });
  return null;
}

/** The workflow the project's assigned scheme uses, if the site holds it. */
function projectWorkflow(site: FakeSite, projectId: string): FakeWorkflow | undefined {
  const scheme = site.schemes.get(site.assigned.get(projectId) ?? '');
  return scheme === undefined ? undefined : [...site.workflows.values()].find((w) => w.name === scheme.defaultWorkflow);
}

/** Transition ID → status ID for the project's workflow: a leftover's own map, else `site.transitions`. */
const transitionsFor = (site: FakeSite, projectId: string): Map<string, string> => projectWorkflow(site, projectId)?.transitions ?? site.transitions;

const scoped = (st: FakeStatus): Record<string, unknown> => ({ ...st, scope: { type: 'GLOBAL' } });

/**
 * Global statuses, kept stateful so a resume finds what it created and Jira's own statuses are there
 * to collide with. Search answers in the recorded T1 page shape (`T1.asUser.run1.json`); the create
 * in A1's status and shape. The workflow create applies `statuses[]` as Jira does (A2 recordings: an
 * entry with an ID overwrites that status's name, category and description, `""` when not sent).
 * UNRECORDED: `GET /statuses?id=` (OpenAPI JiraStatus[]), and the status DELETE (T1's 204, no body).
 */
function statusRoutes(site: FakeSite, req: AdminRequest): AdminResponse | null {
  const { method: m, path: p } = req;
  if (m === 'GET' && p.startsWith('/rest/api/3/statuses/search')) {
    const r = recorded('T1.asUser.run1.json', 'GET', /statuses\/search/);
    const want = decodeURIComponent(/searchString=([^&]*)/.exec(p)?.[1] ?? '').toLowerCase();
    const values = [...site.statuses.values()].filter((st) => st.name.toLowerCase().includes(want)).map(scoped);
    return res(r.status, { ...(r.body as object), total: values.length, values });
  }
  if (m === 'POST' && p === '/rest/api/3/statuses') {
    const r = recorded('A1.asUser.run1.json', 'POST', /statuses$/, 1);
    const want = body(req).statuses as { name: string; statusCategory: string; description?: string }[];
    const taken = want.filter((st) => [...site.statuses.values()].some((x) => x.name.toLowerCase() === st.name.toLowerCase()));
    // The recorded A1 rerun answer: 400 "Status name … already in use" (docs/evidence/sample-schema-plan.md).
    if (taken.length > 0) return res(400, { errorMessages: taken.map((st) => `Status name "${st.name}" already in use. Try a different name.`), errors: {} });
    const made = want.map((st) => {
      let n = 10303;
      while (site.statuses.has(String(n))) n++;
      const created = { id: String(n), name: st.name, statusCategory: st.statusCategory, description: st.description ?? '' };
      site.statuses.set(created.id, created);
      return scoped(created);
    });
    return res(r.status, made);
  }
  if (m === 'GET' && p.startsWith('/rest/api/3/statuses?id=')) {
    const ids = [...p.matchAll(/id=(\d+)/g)].map((x) => x[1] ?? '');
    return res(200, ids.flatMap((id) => (site.statuses.has(id) ? [scoped(site.statuses.get(id) as FakeStatus)] : [])));
  }
  if (m === 'DELETE' && p.startsWith('/rest/api/3/statuses?id=')) {
    site.deleted.push(p);
    for (const x of p.matchAll(/id=(\d+)/g)) site.statuses.delete(x[1] ?? '');
    return rec(recorded('T1.asUser.run1.json', 'DELETE', /statuses\?id=/));
  }
  if (m === 'POST' && p === '/rest/api/3/workflows/create') {
    for (const st of (body(req).statuses as { id?: string; name: string; statusCategory: string; description?: string }[]) ?? []) {
      const existing = st.id === undefined ? undefined : site.statuses.get(st.id);
      if (existing !== undefined) Object.assign(existing, { name: st.name, statusCategory: st.statusCategory, description: st.description ?? '' });
    }
    return workflowStore(site, req);
  }
  return null;
}

function seedIndexOf(i: FakeIssue): unknown {
  return i.properties['trodden.seed'];
}

/** Matches the two JQLs the sample uses: all labelled issues, or the untagged ones. */
function search(site: FakeSite, req: AdminRequest): AdminResponse {
  const jql = String(body(req).jql);
  const projectId = /project = (\d+)/.exec(jql)?.[1] ?? '';
  if (!site.projects.has(projectId)) return res(400, { errorMessages: ['project does not exist'] });
  const all = [...site.issues.values()].filter((i) => i.projectId === projectId);
  const untagged = jql.includes('labels IS EMPTY');
  const hits = untagged ? all.filter((i) => !i.labels.includes('trodden-sample')) : all.filter((i) => i.labels.includes('trodden-sample'));
  // UNRECORDED: `properties` in an enhanced search response (OpenAPI IssueBean.properties).
  return res(200, {
    issues: hits.map((i) => ({ id: i.id, fields: { status: { id: i.statusId }, resolution: i.resolved ? { id: '10000', name: 'Done' } : null }, properties: { 'trodden.seed': seedIndexOf(i) } })),
    isLast: true,
  });
}

function projectRoutes(site: FakeSite, req: AdminRequest): AdminResponse | null {
  const { method: m, path: p } = req;
  const byKey = /^\/rest\/api\/3\/project\/([A-Z][A-Z0-9]+)$/.exec(p);
  if (m === 'GET' && byKey !== null) {
    const taken = [...site.projects.values()].some((x) => x.key === byKey[1]);
    return taken ? res(200, { id: '1', key: byKey[1] }) : rec(recorded('S1.asUser.run1.json', 'GET', /project\//));
  }
  if (m === 'POST' && p === '/rest/api/3/project') {
    const r = recorded('S1.asUser.run1.json', 'POST', /project$/);
    // Jira never reuses a project ID: count every project ever created.
    const id = String(10202 + site.transport.calls.filter((c) => c.method === 'POST' && c.path === '/rest/api/3/project').length - 1);
    const b = body(req);
    site.projects.set(id, { id, key: String(b.key), name: String(b.name), properties: {} });
    return res(r.status, { ...(r.body as object), id: Number(id), key: b.key });
  }
  const prop = /^\/rest\/api\/3\/project\/(\d+)\/properties\/([\w.]+)$/.exec(p);
  if (prop !== null) {
    const project = site.projects.get(prop[1] ?? '');
    // UNRECORDED: project entity properties (OpenAPI EntityProperty).
    if (project === undefined) return res(404, { errorMessages: ['No project'] });
    if (m === 'PUT') {
      project.properties[prop[2] ?? ''] = structuredClone(req.body);
      return res(200, null);
    }
    const value = project.properties[prop[2] ?? ''];
    return value === undefined ? res(404, null) : res(200, { key: prop[2], value });
  }
  if (m === 'GET' && p.startsWith('/rest/api/3/project/search')) {
    const r = recorded('T1.asUser.run1.json', 'GET', /project\/search/);
    return res(r.status, { isLast: true, values: [...site.projects.values()].map((x) => ({ id: x.id, key: x.key, name: x.name, properties: x.properties })) });
  }
  return null;
}

/**
 * The loader's admin role (ADR-0030): the permission scheme, role details and role GETs answer with
 * the BL-01 recording (`BL01-admin-role-before.json`, dev site, read-only); actors added by the POST
 * are kept per project. UNRECORDED: the POST's 200 (OpenAPI ProjectRole), never sent by hand.
 */
function roleRoutes(site: FakeSite, req: AdminRequest): AdminResponse | null {
  const { method: m, path: p } = req;
  const scheme = /^\/rest\/api\/3\/project\/(\d+)\/permissionscheme\?expand=permissions$/.exec(p);
  if (m === 'GET' && scheme !== null) return rec(recorded('BL01-admin-role-before.json', 'GET', /permissionscheme/));
  if (m === 'GET' && /^\/rest\/api\/3\/project\/\d+\/roledetails\?excludeConnectAddons=true$/.test(p)) return rec(recorded('BL01-admin-role-before.json', 'GET', /roledetails\?excludeConnectAddons=true$/));
  const role = /^\/rest\/api\/3\/project\/(\d+)\/role\/(\d+)$/.exec(p);
  if (role === null) return null;
  const key = `${role[1] ?? ''}:${role[2] ?? ''}`;
  const base = rec(recorded('BL01-admin-role-before.json', 'GET', new RegExp(`/role/${role[2] ?? ''}$`)));
  const added = site.roleActors.get(key) ?? [];
  if (m === 'POST') site.roleActors.set(key, [...added, ...((body(req).user as string[] | undefined) ?? []).filter((a) => !added.includes(a))]);
  const actors = [...((base.body as { actors: unknown[] }).actors), ...(site.roleActors.get(key) ?? []).map((a, i) => ({ id: 20000 + i, type: 'atlassian-user-role-actor', actorUser: { accountId: a } }))];
  return res(200, { ...(base.body as object), actors });
}

/**
 * Comments on sample issues (M3-08). GET answers in the recorded P4 page shape
 * (`fixtures/jira/P4-comments-endpoint.json`) with this issue's comments. UNRECORDED: the POST's 201
 * (OpenAPI Comment); its body is not read by the seeder.
 */
function commentRoutes(site: FakeSite, req: AdminRequest): AdminResponse | null {
  const hit = /^\/rest\/api\/3\/issue\/(\d+)\/comment(\?.*)?$/.exec(req.path);
  if (hit === null) return null;
  const issue = site.issues.get(hit[1] ?? '');
  if (issue === undefined) return res(404, { errorMessages: ['Issue does not exist'] });
  if (req.method === 'POST') {
    const id = String(90000 + [...site.issues.values()].reduce((n, i) => n + i.comments.length, 0));
    issue.comments.push({ id, body: structuredClone(body(req).body) });
    return res(201, { id, body: body(req).body });
  }
  const page = JSON.parse(readFileSync('fixtures/jira/P4-comments-endpoint.json', 'utf8')) as { body: { comments: Record<string, unknown>[] } & Record<string, unknown> };
  const template = page.body.comments[0] ?? {};
  const list = issue.comments.map((c) => ({ ...template, id: c.id, body: c.body }));
  return res(200, { ...page.body, comments: list, startAt: 0, total: list.length, maxResults: 50 });
}

/**
 * `GET /issue/{id}/transitions` in the recorded A5 shape (`A5.asApp.run3.json`: every global
 * transition listed, the one into the item's own status included), one entry per transition of the
 * site's workflow. Empty without TRANSITION_ISSUES, as Jira documents.
 */
function transitionsList(site: FakeSite, transitions: Map<string, string>): AdminResponse {
  const r = recorded('A5.asApp.run3.json', 'GET', /transitions$/);
  const template = (r.body as { transitions: Record<string, unknown>[] }).transitions[0] ?? {};
  const list = site.permissions.TRANSITION_ISSUES === false ? [] : [...transitions].map(([id, to]) => ({ ...template, id, to: { ...(template.to as object), id: to } }));
  return res(r.status, { ...(r.body as object), transitions: list });
}

/**
 * `GET /mypermissions` in the recorded P6 shape (`fixtures/jira/P6-mypermissions-browse-granted.json`,
 * asUser; no asApp recording exists): one entry per asked key with `havePermission`.
 */
function permissionRoutes(site: FakeSite, req: AdminRequest): AdminResponse | null {
  if (req.method !== 'GET' || !req.path.startsWith('/rest/api/3/mypermissions?')) return null;
  const p6 = JSON.parse(readFileSync('fixtures/jira/P6-mypermissions-browse-granted.json', 'utf8')) as { status: number; body: { permissions: Record<string, Record<string, unknown>> } };
  const template = p6.body.permissions.BROWSE_PROJECTS ?? {};
  const keys = decodeURIComponent(/permissions=([^&]*)/.exec(req.path)?.[1] ?? '').split(',').filter(Boolean);
  const permissions = Object.fromEntries(keys.map((key) => [key, { ...template, key, havePermission: site.permissions[key] !== false }]));
  return res(p6.status, { permissions });
}

function issueRoutes(site: FakeSite, req: AdminRequest): AdminResponse | null {
  const { method: m, path: p } = req;
  if (m === 'POST' && p === '/rest/api/3/issue') {
    const b = body(req) as { fields: Record<string, unknown>; properties: { key: string; value: unknown }[] };
    const r = recorded('A5.asUser.run1.json', 'POST', /issue$/);
    const id = String(66400 + site.issues.size);
    const f = b.fields as { project: { id: string }; issuetype: { id: string }; labels: string[] };
    site.issues.set(id, { id, projectId: f.project.id, issueTypeId: f.issuetype.id, statusId: projectWorkflow(site, f.project.id)?.initial ?? site.initialStatusId, resolved: false, labels: f.labels, properties: Object.fromEntries(b.properties.map((x) => [x.key, x.value])), fields: b.fields, log: [], comments: [] });
    return res(r.status, { id, key: `TROD-${site.issues.size}` });
  }
  const comments = commentRoutes(site, req);
  if (comments !== null) return comments;
  const one = /^\/rest\/api\/3\/issue\/(\d+)(\/transitions)?(\?fields=status)?$/.exec(p);
  const issue = one === null ? undefined : site.issues.get(one[1] ?? '');
  if (one === null) return null;
  if (issue === undefined) return res(404, { errorMessages: ['Issue does not exist'] });
  if (m === 'PUT') {
    const fields = body(req).fields as Record<string, { id: string }>;
    for (const v of Object.values(fields)) issue.log.push(`team:${v.id}`);
    return rec(recorded('A5.asUser.run1.json', 'PUT', /issue\//));
  }
  if (m === 'GET' && one[2] !== undefined) return transitionsList(site, transitionsFor(site, issue.projectId));
  if (m === 'POST' && one[2] !== undefined) {
    const to = site.permissions.TRANSITION_ISSUES === false ? undefined : transitionsFor(site, issue.projectId).get(String((body(req).transition as { id: string }).id));
    if (to === undefined || to === issue.statusId) return res(400, { errorMessages: ['Transition is not valid'] });
    issue.statusId = to;
    issue.resolved = to === (projectWorkflow(site, issue.projectId)?.done ?? site.doneStatusId);
    issue.log.push(`status:${to}`);
    return rec(recorded('A5.asUser.run1.json', 'POST', /transitions$/, 1));
  }
  // UNRECORDED in M0-02: GET issue?fields=status (OpenAPI IssueBean).
  if (m === 'GET') return res(200, { id: issue.id, fields: { status: { id: issue.statusId } } });
  return null;
}

function deleteRoutes(site: FakeSite, req: AdminRequest): AdminResponse | null {
  if (req.method !== 'DELETE') return null;
  site.deleted.push(req.path);
  const project = /^\/rest\/api\/3\/project\/(\d+)\?enableUndo=false$/.exec(req.path);
  if (project !== null) {
    if (!site.projects.delete(project[1] ?? '')) return res(404, null);
    for (const [id, i] of site.issues) if (i.projectId === project[1]) site.issues.delete(id);
    return rec(recorded('T1.asUser.run1.json', 'DELETE', /project\/\d+\?enableUndo=false/));
  }
  if (req.path.startsWith('/rest/api/3/field/')) return rec(recorded('T1.asUser.run1.json', 'DELETE', /field\/customfield/));
  const wf = /^\/rest\/api\/3\/workflow\/([\w-]+)$/.exec(req.path);
  if (wf !== null) {
    if (!site.workflows.delete(wf[1] ?? '')) return res(404, null);
    return rec(recorded('T1.asUser.run1.json', 'DELETE', /workflow\/[\w-]+$/));
  }
  const ws = /^\/rest\/api\/3\/workflowscheme\/(\d+)$/.exec(req.path);
  if (ws !== null && !site.schemes.delete(ws[1] ?? '')) return res(404, null);
  return rec(recorded('T1.asUser.run1.json', 'DELETE', /workflowscheme\/\d+/));
}

export function fakeSite(): FakeSite {
  const site = {
    issues: new Map<string, FakeIssue>(),
    projects: new Map(),
    deleted: [] as string[],
    failWhen: null,
    // The A2 recording: transitions 11, 21 … 61 into statuses 10303 … 10308.
    transitions: new Map(['11', '21', '31', '41', '51', '61'].map((t, i) => [t, String(10303 + i)])),
    doneStatusId: '10308',
    initialStatusId: '10303',
    roleActors: new Map<string, string[]>(),
    permissions: {},
    statuses: new Map(BUILT_IN_STATUSES.map((st) => [st.id, { ...st }])),
    workflows: new Map(),
    schemes: new Map(),
    assigned: new Map(),
  } as unknown as FakeSite;
  const calls: AdminRequest[] = [];
  const fn = (req: AdminRequest): Promise<AdminResponse> => {
    calls.splice(calls.length, 0, req);
    const injected = site.failWhen?.(req) ?? null;
    if (injected instanceof Error) return Promise.reject(injected);
    if (injected !== null) return Promise.resolve(injected);
    if (req.method === 'POST' && req.path === '/rest/api/3/search/jql') return Promise.resolve(search(site, req));
    const hit = statusRoutes(site, req) ?? deleteRoutes(site, req) ?? projectRoutes(site, req) ?? roleRoutes(site, req) ?? permissionRoutes(site, req) ?? workflowStore(site, req) ?? issueRoutes(site, req) ?? schemaRoutes(req) ?? workflowRoutes(req);
    return hit === null ? Promise.reject(new Error(`no route for ${req.method} ${req.path}`)) : Promise.resolve(hit);
  };
  Object.assign(site, { transport: Object.assign(fn, { calls }) });
  return site;
}

export { res as response };
