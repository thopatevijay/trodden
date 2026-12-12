// Throwaway M0-02 spike: T1 teardown and verification. Finds everything by name (TSPK prefix or the
// TRODSPK project key in template-made schemes), so it works without the run's state.
import { P, Rec, State } from './steps';

type Named = { id: string | number; name: string };
const KEY = 'TRODSPK';
const ours = (n: string) => n.startsWith(P) || n.includes(KEY);

async function list(r: Rec, path: string, pick: (b: any) => Named[]): Promise<Named[]> {
  const res = await r.req('GET', path, undefined, true);
  if (res.status !== 200) return [];
  return pick(res.body).filter((x) => ours(x.name));
}

async function del(r: Rec, items: Named[], path: (id: string) => string): Promise<void> {
  for (const x of items) await r.req('DELETE', path(String(x.id)), undefined, true);
}

const vals = (b: any): Named[] => b.values ?? [];

async function deleteProjects(r: Rec, s: State): Promise<void> {
  for (const k of [s.a5Issue, s.b2Issue].filter(Boolean)) await r.req('DELETE', `/rest/api/3/issue/${k}`, undefined, true);
  const projects = await list(r, `/rest/api/3/project/search?query=${P}&maxResults=50`, vals);
  await del(r, projects, (id) => `/rest/api/3/project/${id}?enableUndo=false`);
}

async function deleteWorkflowObjects(r: Rec): Promise<void> {
  await del(r, await list(r, '/rest/api/3/workflowscheme?maxResults=50', vals), (id) => `/rest/api/3/workflowscheme/${id}`);
  for (const q of [P, KEY]) {
    const wfs = await list(r, `/rest/api/3/workflows/search?queryString=${q}&maxResults=50`, (b) =>
      (b.values ?? []).map((w: { id: string; name: string }) => ({ id: w.id, name: w.name })));
    await del(r, wfs, (id) => `/rest/api/3/workflow/${id}`);
  }
  const statuses = await list(r, `/rest/api/3/statuses/search?searchString=${P}&maxResults=200`, vals);
  if (statuses.length) await r.req('DELETE', `/rest/api/3/statuses?${statuses.map((x) => `id=${x.id}`).join('&')}`, undefined, true);
}

async function deleteScreenObjects(r: Rec): Promise<void> {
  await del(r, await list(r, `/rest/api/3/issuetypescreenscheme?queryString=${KEY}&maxResults=50`, vals), (id) => `/rest/api/3/issuetypescreenscheme/${id}`);
  await del(r, await list(r, `/rest/api/3/screenscheme?queryString=${KEY}&maxResults=50`, vals), (id) => `/rest/api/3/screenscheme/${id}`);
  await del(r, await list(r, `/rest/api/3/screens?queryString=${KEY}&maxResults=100`, vals), (id) => `/rest/api/3/screens/${id}`);
  await del(r, await list(r, `/rest/api/3/issuetypescheme?queryString=${KEY}&maxResults=50`, vals), (id) => `/rest/api/3/issuetypescheme/${id}`);
  await del(r, await list(r, '/rest/api/3/fieldconfigurationscheme?maxResults=50', vals), (id) => `/rest/api/3/fieldconfigurationscheme/${id}`);
  await del(r, await list(r, `/rest/api/3/fieldconfiguration?query=${KEY}&maxResults=50`, vals), (id) => `/rest/api/3/fieldconfiguration/${id}`);
}

async function deleteFieldsAndTypes(r: Rec): Promise<void> {
  await del(r, await list(r, `/rest/api/3/field/search?type=custom&query=${P}&maxResults=100`, vals), (id) => `/rest/api/3/field/${id}`);
  await del(r, await list(r, '/rest/api/3/issuetype', (b) => b as Named[]), (id) => `/rest/api/3/issuetype/${id}`);
}

// T1 is split into four invocations (each under the 25 s resolver limit); fixtures merge them.
export const TEARDOWN: Record<string, (r: Rec, s: State) => Promise<State>> = {
  T1a: async (r, s) => { await deleteProjects(r, s); return {}; },
  T1b: async (r) => { await deleteWorkflowObjects(r); return {}; },
  T1c: async (r) => { await deleteScreenObjects(r); return {}; },
  T1d: async (r) => { await deleteFieldsAndTypes(r); return {}; },
};

// T1.verify: the spike project key returns 404, and no TSPK/TRODSPK object is left anywhere.
export async function verify(r: Rec, s: State): Promise<State> {
  const keys = new Set([s.projectKey ?? KEY, KEY]);
  for (const k of keys) await r.req('GET', `/rest/api/3/project/${k}`, undefined, true);
  await r.req('GET', `/rest/api/3/project/search?query=${P}`, undefined, true);
  await r.req('GET', `/rest/api/3/field/search?type=custom&query=${P}`, undefined, true);
  await r.req('GET', `/rest/api/3/statuses/search?searchString=${P}`, undefined, true);
  await r.req('GET', `/rest/api/3/workflows/search?queryString=${P}`, undefined, true);
  await r.req('GET', '/rest/api/3/workflowscheme?maxResults=50', undefined, true);
  await r.req('GET', `/rest/api/3/screens?queryString=${KEY}`, undefined, true);
  return {};
}
