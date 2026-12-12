// Throwaway M0-02 spike (ADR-0021): the sample-schema steps S1-R1. Not product code.
import { asApp, asUser, assumeTrustedRoute } from '@forge/api';

export type Mode = 'asUser' | 'asApp';
type Json = unknown;
export interface Call {
  method: string; path: string; request?: Json; status: number; ms: number;
  headers: Record<string, string>; body: Json; probe?: boolean;
}
export interface FieldInfo { id: string; contextId: string; options: Record<string, string> }
export interface State {
  projectId?: string; projectKey?: string; amount?: FieldInfo; accountType?: FieldInfo; team?: FieldInfo;
  stage?: FieldInfo; screens?: string[]; issueTypeId?: string; statusIds?: Record<string, string>;
  workflowName?: string; schemeId?: string; a5Issue?: string; b2Issue?: string;
}
export interface Ctx { accountId: string; cloudId: string; siteHost: string }
export interface Variant { mode: Mode; sfx: string }
export type StepFn = (r: Rec, c: Ctx, s: State, v: Variant) => Promise<State>;

export const P = 'TSPK';
const STEPS = ['Triage', 'Finance approval', 'Legal check', 'Refund issued', 'Customer notified', 'Closed'];
const CATS: Record<string, string> = { Triage: 'TODO', Closed: 'DONE' };
const TEAMS = ['Support', 'Finance', 'Legal', 'Payments'];
const STEP_TEAM = ['Support', 'Finance', 'Legal', 'Payments', 'Support', 'Support'];
const KEEP_HEADERS = ['location', 'retry-after', 'beta-retry-after', 'x-ratelimit-limit', 'x-ratelimit-remaining',
  'x-ratelimit-reset', 'x-ratelimit-nearlimit', 'content-type'];
const CF = 'com.atlassian.jira.plugin.system.customfieldtypes:';

export class StepFail extends Error {}

export class Rec {
  calls: Call[] = [];
  constructor(readonly mode: Mode, readonly deadline = Number.POSITIVE_INFINITY) {}
  async req(method: string, path: string, request?: Json, probe = false): Promise<{ status: number; body: any }> {
    if (Date.now() > this.deadline) throw new StepFail('resolver deadline (22 s) reached before this call');
    const t = Date.now();
    const client = this.mode === 'asUser' ? asUser() : asApp();
    const init: Record<string, unknown> = { method, headers: { Accept: 'application/json', 'Content-Type': 'application/json' } };
    if (request !== undefined) init.body = JSON.stringify(request);
    const timeout = new Promise<never>((_, rej) => setTimeout(() => rej(new Error('timeout 15s')), 15000));
    const res = await Promise.race([client.requestJira(assumeTrustedRoute(path), init), timeout]);
    const text = await res.text();
    let body: Json = text;
    try { body = text ? JSON.parse(text) : null; } catch { /* keep text */ }
    const headers: Record<string, string> = {};
    for (const h of KEEP_HEADERS) { const val = res.headers.get(h); if (val) headers[h] = val; }
    this.calls.push({ method, path, request, status: res.status, ms: Date.now() - t, headers, body, probe });
    if (!probe && (res.status < 200 || res.status > 299)) throw new StepFail(`${method} ${path} -> ${res.status}`);
    return { status: res.status, body };
  }
}

// ---------- S1 project ----------
const s1: StepFn = async (r, c, _s, v) => {
  const base = v.mode === 'asUser' ? 'TRODSPK' : 'TRODSPKA';
  let key = '';
  for (let i = 1; i <= 9 && !key; i++) {
    const k = i === 1 ? base : `${base}${i}`;
    const g = await r.req('GET', `/rest/api/3/project/${k}`, undefined, true);
    if (g.status === 404) key = k;
  }
  const res = await r.req('POST', '/rest/api/3/project', {
    key, name: `${P} Refunds spike ${key}`, projectTypeKey: 'business', leadAccountId: c.accountId,
    projectTemplateKey: 'com.atlassian.jira-core-project-templates:jira-core-simplified-task-tracking',
    description: 'Trodden M0-02 throwaway spike project',
  });
  return { projectId: String(res.body.id), projectKey: key };
};

// ---------- S2 / B1 fields ----------
async function makeField(r: Rec, name: string, kind: 'float' | 'select', options: string[]): Promise<FieldInfo> {
  const searcher = kind === 'float' ? 'exactnumber' : 'multiselectsearcher';
  const f = await r.req('POST', '/rest/api/3/field', { name, type: CF + kind, searcherKey: CF + searcher, description: 'Trodden M0-02 spike' });
  const id = String(f.body.id);
  const ctx = await r.req('GET', `/rest/api/3/field/${id}/context`);
  let contextId = ctx.body.values?.[0]?.id as string | undefined;
  if (!contextId) {
    const made = await r.req('POST', `/rest/api/3/field/${id}/context`, { name: `${name} context`, projectIds: [], issueTypeIds: [] });
    contextId = String(made.body.id);
  }
  const opts: Record<string, string> = {};
  if (options.length) {
    const o = await r.req('POST', `/rest/api/3/field/${id}/context/${contextId}/option`, { options: options.map((value) => ({ value })) });
    for (const x of o.body.options ?? []) opts[x.value] = String(x.id);
  }
  return { id, contextId, options: opts };
}

const s2: StepFn = async (r, _c, _s, v) => ({
  amount: await makeField(r, `${P} Amount${v.sfx}`, 'float', []),
  accountType: await makeField(r, `${P} Account type${v.sfx}`, 'select', ['Personal', 'Business']),
  team: await makeField(r, `${P} Team${v.sfx}`, 'select', TEAMS),
});

// ---------- S3 screens ----------
async function projectScreens(r: Rec, projectId: string): Promise<string[]> {
  const itss = await r.req('GET', `/rest/api/3/issuetypescreenscheme/project?projectId=${projectId}`);
  const itssId = itss.body.values?.[0]?.issueTypeScreenScheme?.id;
  const map = await r.req('GET', `/rest/api/3/issuetypescreenscheme/mapping?issueTypeScreenSchemeId=${itssId}`);
  const ssIds = [...new Set<string>((map.body.values ?? []).map((m: { screenSchemeId: string }) => m.screenSchemeId))];
  const ss = await r.req('GET', `/rest/api/3/screenscheme?${ssIds.map((i) => `id=${i}`).join('&')}`);
  const screens = new Set<string>();
  for (const s of ss.body.values ?? []) for (const id of Object.values(s.screens ?? {})) screens.add(String(id));
  return [...screens];
}

async function addToScreens(r: Rec, screens: string[], fieldIds: string[]): Promise<void> {
  for (const sc of screens) {
    const tabs = await r.req('GET', `/rest/api/3/screens/${sc}/tabs`);
    const tab = tabs.body[0].id;
    for (const fieldId of fieldIds) await r.req('POST', `/rest/api/3/screens/${sc}/tabs/${tab}/fields`, { fieldId });
  }
}

const s3: StepFn = async (r, _c, s) => {
  const screens = await projectScreens(r, s.projectId!);
  await addToScreens(r, screens, [s.amount!.id, s.accountType!.id, s.team!.id]);
  return { screens };
};

// ---------- S4 issue type ----------
const s4: StepFn = async (r, _c, s, v) => {
  const it = await r.req('POST', '/rest/api/3/issuetype', { name: `${P} Refund over policy limit${v.sfx}`, type: 'standard', description: 'Trodden M0-02 spike' });
  const scheme = await r.req('GET', `/rest/api/3/issuetypescheme/project?projectId=${s.projectId}`);
  const schemeId = scheme.body.values?.[0]?.issueTypeScheme?.id;
  await r.req('PUT', `/rest/api/3/issuetypescheme/${schemeId}/issuetype`, { issueTypeIds: [String(it.body.id)] });
  return { issueTypeId: String(it.body.id) };
};

// ---------- A1 statuses ----------
const a1: StepFn = async (r, _c, s, v) => {
  await r.req('POST', '/rest/api/3/statuses', { scope: { type: 'PROJECT', project: { id: s.projectId } },
    statuses: [{ name: `${P} Project-scoped probe${v.sfx}`, statusCategory: 'TODO' }] }, true);
  const res = await r.req('POST', '/rest/api/3/statuses', { scope: { type: 'GLOBAL' },
    statuses: STEPS.map((n) => ({ name: `${P} ${n}${v.sfx}`, statusCategory: CATS[n] ?? 'IN_PROGRESS', description: 'Trodden M0-02 spike' })) });
  const statusIds: Record<string, string> = {};
  for (const st of res.body as { id: string; name: string }[]) statusIds[st.name.slice(P.length + 1, st.name.length - v.sfx.length)] = String(st.id);
  return { statusIds };
};

// ---------- A2 workflow ----------
function workflowBody(name: string, ids: Record<string, string>, sfx: string, resolutionId?: string): Json {
  const ref = (n: string) => `s${STEPS.indexOf(n)}`;
  const transitions = [
    { id: '1', name: 'Create', type: 'INITIAL', toStatusReference: ref('Triage'), links: [], actions: [], validators: [], triggers: [], properties: {} },
    ...STEPS.map((n, i) => ({
      id: String(11 + i * 10), name: n, type: 'GLOBAL', toStatusReference: ref(n), links: [], validators: [], triggers: [], properties: {},
      actions: n === 'Closed' && resolutionId ? [{ ruleKey: 'system:update-field', parameters: { field: 'resolution', value: resolutionId } }] : [],
    })),
  ];
  return {
    scope: { type: 'GLOBAL' },
    statuses: STEPS.map((n) => ({ id: ids[n], statusReference: ref(n), name: `${P} ${n}${sfx}`, statusCategory: CATS[n] ?? 'IN_PROGRESS' })),
    workflows: [{ name, description: 'Trodden M0-02 spike', statuses: STEPS.map((n) => ({ statusReference: ref(n), properties: {} })), transitions }],
  };
}

const a2: StepFn = async (r, _c, s, v) => {
  const name = `${P} Refund workflow${v.sfx}`;
  const res = await r.req('GET', '/rest/api/3/resolution');
  const done = (res.body as { id: string; name: string }[]).find((x) => x.name === 'Done') ?? res.body[0];
  const first = await r.req('POST', '/rest/api/3/workflows/create', workflowBody(name, s.statusIds!, v.sfx, done?.id), true);
  if (first.status < 200 || first.status > 299) await r.req('POST', '/rest/api/3/workflows/create', workflowBody(name, s.statusIds!, v.sfx));
  return { workflowName: name };
};

// ---------- A3 / A4 scheme ----------
const a3: StepFn = async (r, _c, s, v) => {
  const res = await r.req('POST', '/rest/api/3/workflowscheme', {
    name: `${P} Refund scheme${v.sfx}`, description: 'Trodden M0-02 spike', defaultWorkflow: s.workflowName,
    issueTypeMappings: s.issueTypeId ? { [s.issueTypeId]: s.workflowName } : {},
  });
  return { schemeId: String(res.body.id) };
};

const a4: StepFn = async (r, _c, s) => {
  await r.req('PUT', '/rest/api/3/workflowscheme/project', { projectId: s.projectId, workflowSchemeId: s.schemeId });
  return {};
};

// ---------- A5 / B2 issues ----------
const opt = (f: FieldInfo, value: string) => ({ id: f.options[value] });

async function createIssue(r: Rec, s: State, summary: string): Promise<string> {
  const fields: Record<string, Json> = { project: { id: s.projectId }, summary, issuetype: s.issueTypeId ? { id: s.issueTypeId } : { name: 'Task' } };
  if (s.amount) fields[s.amount.id] = 1250;
  if (s.accountType) fields[s.accountType.id] = opt(s.accountType, 'Business');
  if (s.team) fields[s.team.id] = opt(s.team, 'Support');
  const res = await r.req('POST', '/rest/api/3/issue', { fields });
  return String(res.body.key);
}

async function moveTo(r: Rec, key: string, step: string, team: FieldInfo, teamName: string, together: boolean): Promise<boolean> {
  const tr = await r.req('GET', `/rest/api/3/issue/${key}/transitions`);
  const t = (tr.body.transitions as { id: string; name: string }[]).find((x) => x.name === step);
  if (!t) throw new StepFail(`no transition ${step}`);
  if (together) {
    const both = await r.req('POST', `/rest/api/3/issue/${key}/transitions`, { transition: { id: t.id }, fields: { [team.id]: opt(team, teamName) } }, true);
    if (both.status >= 200 && both.status < 300) return true;
  }
  await r.req('POST', `/rest/api/3/issue/${key}/transitions`, { transition: { id: t.id } });
  await r.req('PUT', `/rest/api/3/issue/${key}`, { fields: { [team.id]: opt(team, teamName) } });
  return false;
}

const a5: StepFn = async (r, _c, s, v) => {
  const key = await createIssue(r, s, `${P} plan A case${v.sfx}`);
  let together = true;
  for (let i = 1; i < STEPS.length; i++) together = await moveTo(r, key, STEPS[i], s.team!, STEP_TEAM[i], together);
  return { a5Issue: key };
};

const b1: StepFn = async (r, _c, s, v) => {
  const stage = await makeField(r, `${P} Stage${v.sfx}`, 'select', STEPS);
  await addToScreens(r, s.screens ?? [], [stage.id]);
  return { stage };
};

const b2: StepFn = async (r, _c, s, v) => {
  const key = await createIssue(r, s, `${P} plan B case${v.sfx}`);
  for (let i = 0; i < STEPS.length; i++) {
    await r.req('PUT', `/rest/api/3/issue/${key}`, { fields: { [s.stage!.id]: opt(s.stage!, STEPS[i]), [s.team!.id]: opt(s.team!, STEP_TEAM[i]) } });
  }
  return { b2Issue: key };
};

// ---------- R1 changelog ----------
const r1: StepFn = async (r, _c, s) => {
  const issues = [s.a5Issue, s.b2Issue].filter(Boolean);
  const fieldIds = ['status', s.team?.id, s.stage?.id].filter(Boolean);
  await r.req('POST', '/rest/api/3/changelog/bulkfetch', { issueIdsOrKeys: issues, fieldIds, maxResults: 100 });
  return {};
};

export const STEP_FNS: Record<string, StepFn> = { S1: s1, S2: s2, S3: s3, S4: s4, A1: a1, A2: a2, A3: a3, A4: a4, A5: a5, B1: b1, B2: b2, R1: r1 };
