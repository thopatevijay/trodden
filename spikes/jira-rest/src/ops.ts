// Throwaway M0-03 spike: setup, seeding and probes P1-P9. Not product code.
import { sql } from '@forge/sql';
import { Rec } from './http';

export const KEY = 'TRODJR';
export const NO_BROWSE = ['TRODJRX', 'TRODJRY', 'TRODJRZ'];
const TEAM_FIELD = 'TRODJR Team';
const TEAMS = ['Triage', 'Engineering', 'QA'];
const N = 60;
const CF = 'com.atlassian.jira.plugin.system.customfieldtypes:';
type Params = Record<string, unknown>;
export type Op = (r: Rec, p: Params) => Promise<unknown>;

// ---------- discovery of the spike's own objects (not recorded) ----------
interface Ctx { projectId: string; lead: string; issueTypeId: string; teamId: string; teamOpts: Record<string, string> }
async function ctx(r: Rec): Promise<Ctx> {
  const p = (await r.req('GET', `/rest/api/3/project/${KEY}`, undefined, false)).body;
  const it = (p.issueTypes as { id: string; name: string; subtask: boolean }[]).find((t) => t.name === 'Task') ?? p.issueTypes.find((t: { subtask: boolean }) => !t.subtask);
  const f = (await r.req('GET', `/rest/api/3/field/search?type=custom&query=${encodeURIComponent(TEAM_FIELD)}`, undefined, false)).body.values[0];
  const c = (await r.req('GET', `/rest/api/3/field/${f.id}/context`, undefined, false)).body.values[0];
  const o = (await r.req('GET', `/rest/api/3/field/${f.id}/context/${c.id}/option`, undefined, false)).body.values as { id: string; value: string }[];
  return { projectId: String(p.id), lead: p.lead.accountId, issueTypeId: String(it.id), teamId: f.id, teamOpts: Object.fromEntries(o.map((x) => [x.value, x.id])) };
}

// ---------- admin setup (asUser from the project page) ----------
async function createProject(r: Rec, key: string, lead: string, templates: [string, string][]): Promise<string> {
  const g = await r.req('GET', `/rest/api/3/project/${key}`);
  if (g.status === 200) return String(g.body.id);
  for (const [type, template] of templates) {
    const res = await r.req('POST', '/rest/api/3/project', { key, name: `${key} spike`, projectTypeKey: type, projectTemplateKey: template, leadAccountId: lead, description: 'Trodden M0-03 spike' });
    if (res.status === 201) return String(res.body.id);
  }
  throw new Error(`could not create ${key}`);
}

async function projectScreens(r: Rec, projectId: string): Promise<string[]> {
  const itss = await r.ok('GET', `/rest/api/3/issuetypescreenscheme/project?projectId=${projectId}`);
  const map = await r.ok('GET', `/rest/api/3/issuetypescreenscheme/mapping?issueTypeScreenSchemeId=${itss.values[0].issueTypeScreenScheme.id}`);
  const ids = [...new Set<string>(map.values.map((m: { screenSchemeId: string }) => m.screenSchemeId))];
  const ss = await r.ok('GET', `/rest/api/3/screenscheme?${ids.map((i) => `id=${i}`).join('&')}`);
  return [...new Set<string>(ss.values.flatMap((s: { screens: Record<string, number> }) => Object.values(s.screens).map(String)))];
}

const setup: Op = async (r, p) => {
  const lead = String(p.accountId);
  const projectId = await createProject(r, KEY, lead, [
    ['software', 'com.pyxis.greenhopper.jira:gh-simplified-kanban-classic'],
    ['business', 'com.atlassian.jira-core-project-templates:jira-core-simplified-process-control'],
  ]);
  const found = await r.ok('GET', `/rest/api/3/field/search?type=custom&query=${encodeURIComponent(TEAM_FIELD)}`);
  let fieldId = found.values[0]?.id as string | undefined;
  if (!fieldId) {
    const f = await r.ok('POST', '/rest/api/3/field', { name: TEAM_FIELD, type: `${CF}select`, searcherKey: `${CF}multiselectsearcher`, description: 'Trodden M0-03 spike' });
    fieldId = String(f.id);
    const c = await r.ok('GET', `/rest/api/3/field/${fieldId}/context`);
    await r.ok('POST', `/rest/api/3/field/${fieldId}/context/${c.values[0].id}/option`, { options: TEAMS.map((value) => ({ value })) });
  }
  for (const sc of await projectScreens(r, projectId)) {
    const tab = (await r.ok('GET', `/rest/api/3/screens/${sc}/tabs`))[0].id;
    await r.req('POST', `/rest/api/3/screens/${sc}/tabs/${tab}/fields`, { fieldId });
  }
  return { projectId, fieldId };
};

const noBrowse: Op = async (r, p) => {
  const schemes = await r.ok('GET', '/rest/api/3/permissionscheme');
  let schemeId = schemes.permissionSchemes.find((s: { name: string }) => s.name === 'TRODJR no browse')?.id;
  if (!schemeId) schemeId = (await r.ok('POST', '/rest/api/3/permissionscheme', { name: 'TRODJR no browse', description: 'Trodden M0-03 spike: grants nothing', permissions: [] })).id;
  const ids: Record<string, string> = {};
  for (const key of NO_BROWSE) {
    ids[key] = await createProject(r, key, String(p.accountId), [['business', 'com.atlassian.jira-core-project-templates:jira-core-simplified-task-tracking']]);
    await r.ok('PUT', `/rest/api/3/project/${ids[key]}/permissionscheme`, { id: schemeId });
  }
  return { schemeId, ids };
};

const teardownNoBrowse: Op = async (r) => {
  for (const key of NO_BROWSE) await r.req('DELETE', `/rest/api/3/project/${key}?enableUndo=false`);
  const schemes = await r.ok('GET', '/rest/api/3/permissionscheme');
  const s = schemes.permissionSchemes.find((x: { name: string }) => x.name === 'TRODJR no browse');
  if (s) await r.req('DELETE', `/rest/api/3/permissionscheme/${s.id}`);
  for (const key of NO_BROWSE) await r.req('GET', `/rest/api/3/project/${key}`);
  return {};
};

// ---------- P5-P7 (asUser) ----------
async function pid(r: Rec, key: string): Promise<number> {
  return Number((await r.req('GET', `/rest/api/3/project/${key}`, undefined, false)).body?.id ?? 0);
}
const permBody = (browse: number[], admin: number[]) => ({ projectPermissions: [
  { permissions: ['BROWSE_PROJECTS'], projects: browse },
  { permissions: ['ADMINISTER_PROJECTS'], projects: admin },
] });
const p5granted: Op = async (r, p) => {
  const own = await pid(r, KEY); const x = await pid(r, NO_BROWSE[0]!);
  await r.req('POST', '/rest/api/3/permissions/check', permBody([own, Number(p.contextProjectId), x], [own]));
  return {};
};
const p5denied: Op = async (r) => {
  const ids = await Promise.all(NO_BROWSE.map((k) => pid(r, k)));
  await r.req('POST', '/rest/api/3/permissions/check', permBody(ids, [ids[0]!]));
  return {};
};
const p5limit: Op = async (r) => {
  await r.req('POST', '/rest/api/3/permissions/check', { projectPermissions: [{ permissions: ['BROWSE_PROJECTS'], projects: Array.from({ length: 1001 }, (_, i) => 20000 + i) }] });
  return {};
};
const p6: Op = async (r) => {
  for (const key of [KEY, NO_BROWSE[0]!]) await r.req('GET', `/rest/api/3/mypermissions?permissions=BROWSE_PROJECTS&projectId=${await pid(r, key)}`);
  return {};
};
const p7: Op = async (r) => {
  await r.req('GET', `/rest/api/3/project/${NO_BROWSE[0]}`);
  await r.req('GET', `/rest/api/3/issue/${NO_BROWSE[0]}-1`);
  await r.req('GET', `/rest/api/3/issue/${KEY}-99999`);
  return {};
};

// ---------- seeding (asApp from the web trigger) ----------
const create: Op = async (r) => {
  const c = await ctx(r);
  const q = new URLSearchParams({ jql: `project = ${KEY}`, maxResults: '100', fields: 'summary' });
  const existing = (await r.ok('GET', `/rest/api/3/search/jql?${q}`)).issues.length as number;
  const start = existing;
  const count = Math.min(10, N - start);
  if (count <= 0) return { existing };
  const issueUpdates = Array.from({ length: count }, (_, j) => ({
    fields: { project: { id: c.projectId }, issuetype: { id: c.issueTypeId }, summary: `TRODJR spike case ${String(start + j + 1).padStart(2, '0')}`, [c.teamId]: { id: c.teamOpts.Triage } },
  }));
  await r.ok('POST', '/rest/api/3/issue/bulk', { issueUpdates });
  return { existing, created: count };
};

interface Status { id: string; name: string; statusCategory: { key: string } }
function plan(i: number, statuses: Status[]): string[] {
  const todo = statuses.filter((s) => s.statusCategory.key === 'new');
  const mid = [...todo.slice(1), ...statuses.filter((s) => s.statusCategory.key === 'indeterminate')].map((s) => s.id);
  const done = statuses.find((s) => s.statusCategory.key === 'done')!.id;
  const n = 4 + (i % 4); // 4-7 transitions
  const seq = [...mid];
  const [a, b] = [mid[mid.length - 2] ?? mid[0]!, mid[mid.length - 1]!];
  while (seq.length < n - 1) seq.push(seq[seq.length - 1] === b ? a : b);
  seq.length = n - 1;
  seq.push(done);
  if (i % 10 === 0) seq.push(b, done); // 10% reopen
  return seq;
}
const teamFor = (statusIdx: number) => TEAMS[Math.min(statusIdx, TEAMS.length - 1)]!;

const walk: Op = async (r, p) => {
  const c = await ctx(r);
  const types = (await r.ok('GET', `/rest/api/3/project/${KEY}/statuses`)) as { id: string; statuses: Status[] }[];
  const statuses = types.find((t) => t.id === c.issueTypeId)!.statuses;
  const order = statuses.map((s) => s.id);
  for (let i = Number(p.from); i < Number(p.to); i++) {
    const key = `${KEY}-${i + 1}`;
    const tr = (await r.ok('GET', `/rest/api/3/issue/${key}/transitions`)).transitions as { id: string; to: { id: string } }[];
    const byTo = Object.fromEntries(tr.map((t) => [t.to.id, t.id]));
    for (const [step, to] of plan(i, statuses).entries()) {
      await r.ok('PUT', `/rest/api/3/issue/${key}`, { fields: { [c.teamId]: { id: c.teamOpts[teamFor(order.indexOf(to))] } } }); // team before the move
      const t = byTo[to];
      if (!t) throw new Error(`${key}: no transition to ${to}`);
      await r.ok('POST', `/rest/api/3/issue/${key}/transitions`, { transition: { id: t } });
      if (step === 0 && i % 2 === 0) await r.ok('PUT', `/rest/api/3/issue/${key}/assignee`, { accountId: c.lead });
    }
    if (i % 5 === 0) {
      for (let k = 0; k < 1 + (i % 3); k++) {
        await r.ok('POST', `/rest/api/3/issue/${key}/comment`, { body: { type: 'doc', version: 1, content: [{ type: 'paragraph', content: [{ type: 'text', text: `Spike comment ${k + 1} on case ${i + 1}` }] }] } });
      }
    }
  }
  return {};
};

// Issues start assigned to the project lead (template default), so the change is an unassign.
const unassign: Op = async (r, p) => {
  for (let i = Number(p.from); i < Number(p.to); i += 1) {
    if (i % 2 === 0) await r.ok('PUT', `/rest/api/3/issue/${KEY}-${i + 1}/assignee`, { accountId: null });
  }
  return {};
};

// ---------- probes (asApp) ----------
const jql = (k: string) => `project = ${k} AND issuetype = Task AND statusCategory = Done ORDER BY resolutiondate DESC`;
const p1: Op = async (r, p) => {
  const c = await ctx(r);
  const q = new URLSearchParams({ jql: jql(KEY), fields: `status,resolutiondate,issuetype,${c.teamId}`, maxResults: String(p.max ?? 50) });
  if (p.token) q.set('nextPageToken', String(p.token));
  await r.req('GET', `/rest/api/3/search/jql?${q}`);
  return {};
};
const p1cap: Op = async (r) => {
  await r.req('GET', `/rest/api/3/search/jql?${new URLSearchParams({ jql: 'created >= -3650d ORDER BY created DESC', fields: 'summary', maxResults: '5000' })}`);
  return {};
};
const p2: Op = async (r, p) => {
  const c = await ctx(r);
  const ids: string[] = [];
  let token: string | undefined;
  do {
    const q = new URLSearchParams({ jql: `project = ${KEY} ORDER BY key ASC`, fields: 'summary', maxResults: '100', ...(token ? { nextPageToken: token } : {}) });
    const b = (await r.req('GET', `/rest/api/3/search/jql?${q}`, undefined, false)).body;
    ids.push(...b.issues.map((x: { id: string }) => x.id));
    token = b.nextPageToken;
  } while (token);
  const fieldIds = p.wide ? ['status', 'assignee', c.teamId] : ['status'];
  await r.req('POST', '/rest/api/3/changelog/bulkfetch', { issueIdsOrKeys: ids, fieldIds, ...(p.max ? { maxResults: Number(p.max) } : {}), ...(p.token ? { nextPageToken: p.token } : {}) });
  return {};
};
const p3: Op = async (r) => {
  for (const n of [1, 2, 11]) await r.req('GET', `/rest/api/3/issue/${KEY}-${n}/changelog`);
  return {};
};
const p4: Op = async (r) => {
  await r.req('GET', `/rest/api/3/issue/${KEY}-6/comment`);
  await r.req('GET', `/rest/api/3/search/jql?${new URLSearchParams({ jql: `project = ${KEY} AND key in (${KEY}-6, ${KEY}-11)`, fields: 'comment' })}`);
  return {};
};
const p8: Op = async (r) => {
  const c = await ctx(r);
  await r.req('GET', `/rest/api/3/statuses/search?projectId=${c.projectId}&maxResults=50`);
  await r.req('GET', '/rest/api/3/field');
  return {};
};
const p9: Op = async (r) => {
  const n = 120;
  const t = Date.now();
  await Promise.all(Array.from({ length: n }, () => r.req('GET', `/rest/api/3/issue/${KEY}-1?fields=summary`).catch(() => undefined)));
  return { burst: n, elapsedMs: Date.now() - t };
};

// ---------- M2-07: evidence lookup (issue bulkfetch, summary only; reads) ----------
// asUser on three TRODJR issues plus an ID that does not exist; asApp on the same plus TRODJR-57, so a
// replay can model an issue the user is not shown while the app still finds it.
const EVIDENCE = ['66483', '66482', '66481', '99999999'];
const evidenceUser: Op = async (r) => {
  await r.req('POST', '/rest/api/3/issue/bulkfetch', { issueIdsOrKeys: EVIDENCE, fields: ['summary'] });
  return {};
};
const evidenceApp: Op = async (r) => {
  await r.req('POST', '/rest/api/3/issue/bulkfetch', { issueIdsOrKeys: [...EVIDENCE.slice(0, 3), '66480', EVIDENCE[3]], fields: ['summary'] });
  return {};
};

// ---------- M2-08: Forge SQL responses for the guarded version insert (asApp; scratch table) ----------
// Records what @forge/sql returns for the exact INSERT ... SELECT ... HAVING form: 1 row inserted, 0 rows
// when the base_n guard misses, and the error a UNIQUE (procedure_id, n) collision raises.
const SPIKE_DDL = 'CREATE TABLE IF NOT EXISTS spike_version (id VARCHAR(64) NOT NULL PRIMARY KEY, procedure_id VARCHAR(64) NOT NULL, n INT NOT NULL, base_n INT NOT NULL, CONSTRAINT uq_spike_version_procedure_n UNIQUE (procedure_id, n))';
const GUARDED = 'INSERT INTO spike_version (id, procedure_id, n, base_n) SELECT ?, ?, COALESCE(MAX(n), 0) + 1, ? FROM spike_version WHERE procedure_id = ? HAVING COALESCE(MAX(n), 0) = ?';
const errorShape = (e: unknown) => {
  const o = e as Record<string, unknown>;
  return { name: (e as Error)?.constructor?.name, code: o.code, message: o.message, suggestion: o.suggestion, context: o.context, responseDetails: o.responseDetails, keys: Object.keys(o) };
};
async function step(label: string, run: () => Promise<unknown>) {
  try { return { label, ok: true, result: await run() }; } catch (e) { return { label, ok: false, error: errorShape(e) }; }
}
const sqlprobe: Op = async () => {
  const p = `proc-${Date.now()}`;
  const ins = (id: string, base: number) => sql.prepare(GUARDED).bindParams(id, p, base, p, base).execute();
  return [
    await step('ddl', () => sql.executeDDL(SPIKE_DDL)),
    await step('guarded-insert-base0', () => ins(`${p}-a`, 0)),
    await step('guarded-insert-base0-again', () => ins(`${p}-b`, 0)),
    await step('guarded-insert-base1', () => ins(`${p}-c`, 1)),
    await step('duplicate-key', () => sql.prepare('INSERT INTO spike_version (id, procedure_id, n, base_n) VALUES (?, ?, ?, ?)').bindParams(`${p}-d`, p, 1, 0).execute()),
    await step('select-max', () => sql.prepare('SELECT MAX(n) AS n FROM spike_version WHERE procedure_id = ?').bindParams(p).execute()),
    await step('update-zero', () => sql.prepare('UPDATE spike_version SET base_n = ? WHERE id = ?').bindParams(9, 'no-such-id').execute()),
  ];
};

// M2-08: user search for the owner picker (asUser, read:jira-user).
const usersearch: Op = async (r) => {
  await r.req('GET', `/rest/api/3/user/assignable/search?project=${KEY}&maxResults=10`);
  await r.req('GET', `/rest/api/3/user/assignable/search?project=${KEY}&query=zzzz-no-such-user&maxResults=10`);
  return {};
};

export const USER_OPS: Record<string, Op> = { setup, noBrowse, teardownNoBrowse, p5granted, p5denied, p5limit, p6, p7, evidence: evidenceUser, usersearch };
export const APP_OPS: Record<string, Op> = { create, walk, unassign, p1, p1cap, p2, p3, p4, p8, p9, evidence: evidenceApp, sqlprobe };
