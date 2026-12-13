// Throwaway M0-06 spike: a graph:connector whose onConnectionChange stores the payload in KVS, and an
// asApp web trigger that runs one named Teamwork Graph probe and returns the raw SDK result as JSON
// (captured with curl, scrubbed locally into fixtures/teamwork-graph/). Not product code.
import api, { route } from '@forge/api';
import { kvs } from '@forge/kvs';
import { graph, types } from '@forge/teamwork-graph';

type Input = Record<string, unknown>;
type WebResponse = { statusCode: number; headers: Record<string, string[]>; body: string };

const DOC = 'atlassian:document';
const CONN_KEY = 'connection-events';

/** JSON-safe copy of anything, including Error objects and their own properties. */
function ser(v: unknown): unknown {
  if (v instanceof Error) {
    const own: Record<string, unknown> = { name: v.name, message: v.message };
    for (const k of Object.getOwnPropertyNames(v)) if (k !== 'stack') own[k] = ser((v as unknown as Record<string, unknown>)[k]);
    return own;
  }
  if (Array.isArray(v)) return v.map(ser);
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, ser(x)]));
  return v;
}

export async function onConnectionChange(payload: unknown, context: unknown): Promise<void> {
  const event = { receivedAt: new Date().toISOString(), payload: ser(payload), context: ser(context) };
  console.log(`TWGSPIKE|connection-change|${JSON.stringify(event)}`);
  const prior = ((await kvs.get(CONN_KEY)) as unknown[] | undefined) ?? [];
  await kvs.set(CONN_KEY, [...prior, event]);
}

/** The connection ID from the latest stored event, unless the probe input overrides it. */
async function connectionId(input: Input): Promise<string> {
  if (typeof input.connectionId === 'string') return input.connectionId;
  const events = ((await kvs.get(CONN_KEY)) as { payload?: Record<string, unknown> }[] | undefined) ?? [];
  const p = events.at(-1)?.payload ?? {};
  const nested = p.connection as Record<string, unknown> | undefined;
  const id = p.connectionId ?? nested?.id ?? nested?.connectionId;
  return typeof id === 'string' ? id : '';
}

const STEPS = [
  'Log the handover request with the asset tag',
  'Facilities checks the laptop condition',
  'IT wipes the disk and reimages',
  'Security revokes device certificates',
  'Facilities shelves the laptop in the spares cage',
  'Close the request with the shelf location',
];

function procedureText(title: string, revision: number): string {
  const steps = STEPS.map((s, i) => `${i + 1}. ${s} (seen in ${40 - i * 3 - revision} of 40 cases)`);
  return [`# ${title}`, '', `Revision ${revision}. Fictional spike procedure; no real data.`, '', ...steps].join('\n');
}

function doc(id: string, title: string, revision: number, principals: types.Principal[], usn: number): types.DocumentObject {
  const now = new Date().toISOString();
  return {
    schemaVersion: '1.0',
    id,
    updateSequenceNumber: usn,
    displayName: title,
    description: `Fictional spike procedure ${id}, revision ${revision}`,
    url: `https://trodden.example/spike/procedures/${id}`,
    createdAt: '2026-12-12T00:00:00.000Z',
    lastUpdatedAt: now,
    permissions: { accessControls: [{ principals }] },
    'atlassian:document': {
      type: { category: 'DOCUMENT', mimeType: 'text/markdown' },
      content: { mimeType: 'text/markdown', text: procedureText(title, revision) },
    },
  };
}

function str(input: Input, key: string): string {
  const v = input[key];
  if (typeof v !== 'string' || !v) throw new Error(`input.${key} is required`);
  return v;
}

async function put(input: Input, id: string, title: string, revision: number, principals: types.Principal[]): Promise<unknown> {
  const usn = typeof input.usn === 'number' ? input.usn : revision;
  const request = { objects: [doc(id, title, revision, principals, usn)], connectionId: await connectionId(input) };
  return { request, response: await graph.setObjects(request) };
}

async function jira(r: ReturnType<typeof route>): Promise<unknown> {
  const res = await api.asApp().requestJira(r);
  return { path: r.value, status: res.status, body: await res.json().catch(() => null) };
}

const G1_ID = 'twg-spike-g1-quillfeather';
const G1_TITLE = 'Quillfeather laptop handover procedure';
const G4_ID = 'twg-spike-g4-marrowpine';
const G4_TITLE = 'Marrowpine badge return procedure';

const PROBES: Record<string, (input: Input) => Promise<unknown>> = {
  conn: async () => ({ events: (await kvs.get(CONN_KEY)) ?? [] }),
  // Account and group IDs for the principal probes (asApp, read:jira-user).
  lookup: async (input) => ({
    groups: await jira(route`/rest/api/3/groups/picker?maxResults=${50}`),
    users: input.users ? await jira(route`/rest/api/3/users/search?maxResults=${100}`) : null,
    members: typeof input.groupId === 'string' ? await jira(route`/rest/api/3/group/member?groupId=${input.groupId}&maxResults=${50}`) : null,
    myself: typeof input.accountId === 'string' ? await jira(route`/rest/api/3/user/groups?accountId=${input.accountId}`) : null,
  }),
  G1: (input) => put(input, G1_ID, G1_TITLE, 1, [{ type: 'USER', atlassianAccountId: str(input, 'accountId') }]),
  G2: (input) => put({ ...input, usn: 2 }, G1_ID, G1_TITLE, 2, [{ type: 'USER', atlassianAccountId: str(input, 'accountId') }]),
  // G3: one document per principal shape, so each type is accepted or rejected on its own.
  G3: (input) => {
    const variant = str(input, 'variant');
    return put(input, `twg-spike-g3-${variant}`, `Tallowmere spike procedure ${variant}`, 1, input.principals as types.Principal[]);
  },
  G4: (input) => put(input, G4_ID, G4_TITLE, 1, [{ type: 'GROUP', id: str(input, 'groupId') }]),
  G4user: (input) => put(input, G4_ID, G4_TITLE, 1, input.principals as types.Principal[]),
  setGroups: async (input) => {
    const request = { groups: input.groups as types.GroupPayload[], connectionId: await connectionId(input) };
    return { request, response: await graph.setGroups(request) };
  },
  // Connector-side identities, so a GROUP principal can point at a group this connector owns.
  setUsers: async (input) => {
    const request = { users: input.users as types.UserPayload[], connectionId: await connectionId(input) };
    return { request, response: await graph.setUsers(request) };
  },
  mapUsers: async (input) => {
    const request = { directMappings: input.directMappings as types.UserMapping[], connectionId: await connectionId(input) };
    return { request, response: await graph.mapUsers(request) };
  },
  getGroup: async (input) => {
    const request = { externalId: str(input, 'externalId'), connectionId: await connectionId(input) };
    return { request, response: await graph.getGroupByExternalId(request) };
  },
  get: async (input) => {
    const request = { objectType: DOC, externalId: str(input, 'externalId'), connectionId: await connectionId(input) };
    return { request, response: await graph.getObjectByExternalId(request) };
  },
  G5: async (input) => {
    const request = { objectType: DOC, externalId: str(input, 'externalId'), connectionId: await connectionId(input) };
    return { request, response: await graph.getObjectIndexStatusByExternalId(request) };
  },
  G7: async (input) => {
    const request = { objectType: DOC, externalIds: input.externalIds as string[], connectionId: await connectionId(input) };
    return { request, response: await graph.deleteObjectsByExternalId(request) };
  },
  G8: (input) => put(input, 'twg-spike-g8-unconnected', 'Ashgrove spike procedure', 1, [{ type: 'USER', atlassianAccountId: str(input, 'accountId') }]),
};

export async function run(request: { body?: string }): Promise<WebResponse> {
  const input = JSON.parse(request.body || '{}') as Input;
  const probe = PROBES[String(input.op)];
  const started = Date.now();
  let result: unknown = null;
  let error: unknown;
  if (!probe) error = `unknown op ${String(input.op)}`;
  else {
    try { result = await probe(input); } catch (e) { error = ser(e); }
  }
  const body = { op: input.op, mode: 'asApp', at: new Date(started).toISOString(), ms: Date.now() - started, error, result: ser(result) };
  return { statusCode: 200, headers: { 'Content-Type': ['application/json'] }, body: JSON.stringify(body) };
}
