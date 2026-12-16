import { describe, expect, it, vi } from 'vitest';
import { RESERVED_STATUS_NAMES } from '../../domain/sample/refund-ground-truth';
import { recorded } from '../../handlers/sample/jira.testkit';
import { ensureStatuses, ensureWorkflow, SAMPLE_TAG, StatusNameError, type AdminRequest, type AdminResponse, type WorkflowStatus } from './admin';
import { readStatus } from './sample-issues';

vi.mock('@forge/api', () => ({ default: {}, assumeTrustedRoute: (p: string) => p }));

/**
 * The sample never modifies a status it didn't create (fix of 2026-12-16: #114's seed reused Jira's
 * built-in "Closed", status 6, and the workflow create stored it as "CLOSED" site-wide).
 */

const replay = (route: (r: AdminRequest) => AdminResponse | null) => {
  const calls: AdminRequest[] = [];
  const t = (r: AdminRequest): Promise<AdminResponse> => {
    calls.push(r);
    const hit = route(r);
    return hit === null ? Promise.reject(new Error(`no route ${r.method} ${r.path}`)) : Promise.resolve(hit);
  };
  return Object.assign(t, { calls });
};
const ok = (body: unknown): AdminResponse => ({ status: 200, retryAfter: null, body });
type Row = { id: string; name: string; statusCategory: string; description?: string };
/** A status search over `rows` (substring, as Jira's searchString), and a create that echoes new IDs. */
const statusSite = (rows: Row[]) =>
  replay((r) => {
    if (r.method === 'GET' && r.path.startsWith('/rest/api/3/statuses/search')) {
      const want = decodeURIComponent(/searchString=([^&]*)/.exec(r.path)?.[1] ?? '').toLowerCase();
      return ok({ isLast: true, values: rows.filter((x) => x.name.toLowerCase().includes(want)) });
    }
    if (r.method === 'POST' && r.path === '/rest/api/3/statuses') {
      return ok((r.body as { statuses: { name: string; statusCategory: string }[] }).statuses.map((x, i) => ({ id: String(10600 + i), name: x.name, statusCategory: x.statusCategory })));
    }
    return null;
  });
const posts = (t: { calls: AdminRequest[] }) => t.calls.filter((c) => c.method !== 'GET');

describe('what the recorded fixtures show about the workflow create (M0-02 A1/A2)', () => {
  it('statuses[] with an ID overwrites that global status: the A1 description comes back empty from A2', () => {
    const a1 = recorded('A1.asUser.run1.json', 'POST', /statuses$/, 1);
    const a2 = recorded('A2.asUser.run1.json', 'POST', /workflows\/create/);
    const before = (a1.body as Row[]).find((x) => x.id === '10303');
    const after = (a2.body as { statuses: Row[] }).statuses.find((x) => x.id === '10303');
    expect(before?.description).toBe('Trodden M0-02 spike');
    expect(after?.description).toBe('');
  });

  it('a different name on an existing ID is a rename: refused in asApp run1 only because the name was taken', () => {
    const created = (recorded('A1.asApp.run1.json', 'POST', /statuses$/, 1).body as Row[]).find((x) => x.id === '10309');
    const call = recorded('A2.asApp.run1.json', 'POST', /workflows\/create/) as unknown as { request: { statuses: Row[] }; body: { errorMessages: string[] } };
    expect(created?.name).toBe('TSPK Triage app');
    expect(call.request.statuses.find((x) => x.id === '10309')?.name).toBe('TSPK Triage');
    expect(call.body.errorMessages).toContain('Status name "TSPK Triage" already in use. Try a different name.');
  });
});

describe('ensureStatuses: only statuses the sample owns', () => {
  it.each(RESERVED_STATUS_NAMES.flatMap((n) => [n, n.toUpperCase(), ` ${n.toLowerCase()} `]))('refuses the reserved name %j before any call', async (name) => {
    const t = statusSite([]);
    await expect(ensureStatuses(t, [{ name, category: 'DONE' }], { owned: new Set(), suffix: 'TROD' })).rejects.toMatchObject({ code: 'reserved_status_name' });
    expect(t.calls).toEqual([]);
  });

  it('creates every free name, tagged, and reports the stored name', async () => {
    const t = statusSite([]);
    const out = await ensureStatuses(t, [{ name: 'REQ IN', category: 'TODO' }, { name: 'CASE CLOSED', category: 'DONE' }], { owned: new Set(), suffix: 'TROD' });
    expect(out).toEqual([{ id: '10600', name: 'REQ IN', category: 'TODO', created: true }, { id: '10601', name: 'CASE CLOSED', category: 'DONE', created: true }]);
    expect(posts(t)[0]?.body).toEqual({ scope: { type: 'GLOBAL' }, statuses: [{ name: 'REQ IN', statusCategory: 'TODO', description: SAMPLE_TAG }, { name: 'CASE CLOSED', statusCategory: 'DONE', description: SAMPLE_TAG }] });
  });

  it('reuses a same-name status only when this sample recorded it, as Jira stores it, with no write', async () => {
    const t = statusSite([{ id: '10450', name: 'req in', statusCategory: 'TODO' }]);
    const out = await ensureStatuses(t, [{ name: 'REQ IN', category: 'TODO' }], { owned: new Set(['10450']), suffix: 'TROD' });
    expect(out).toEqual([{ id: '10450', name: 'req in', category: 'TODO', created: false }]);
    expect(posts(t)).toEqual([]);
  });

  it("never adopts a foreign same-name status: it creates its own under a '(KEY)' suffix", async () => {
    const t = statusSite([{ id: '10777', name: 'REQ IN', statusCategory: 'TODO' }]);
    const out = await ensureStatuses(t, [{ name: 'REQ IN', category: 'TODO' }], { owned: new Set(), suffix: 'TROD2' });
    expect(out).toEqual([{ id: '10600', name: 'REQ IN (TROD2)', category: 'TODO', created: true }]);
    expect(out.map((s) => s.id)).not.toContain('10777');
  });

  it('fails with status_taken when the suffixed name is foreign too, and creates nothing', async () => {
    const t = statusSite([{ id: '10777', name: 'REQ IN', statusCategory: 'TODO' }, { id: '10778', name: 'REQ IN (TROD)', statusCategory: 'TODO' }]);
    const err = await ensureStatuses(t, [{ name: 'REQ IN', category: 'TODO' }], { owned: new Set(), suffix: 'TROD' }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(StatusNameError);
    expect(err).toMatchObject({ code: 'status_taken', statusName: 'REQ IN' });
    expect(posts(t)).toEqual([]);
  });
});

describe('ensureWorkflow: the write payload', () => {
  const wf = (statuses: WorkflowStatus[]) => {
    const t = replay((r) => (r.method === 'GET' ? ok({ isLast: true, values: [] }) : { status: 200, retryAfter: null, body: recorded('A2.asUser.run1.json', 'POST', /workflows\/create/).body }));
    return { t, run: () => ensureWorkflow(t, 'Trodden sample workflow (TROD)', statuses, '10000') };
  };
  const st = (id: string, name: string, owned: boolean, category = 'IN_PROGRESS'): WorkflowStatus => ({ id, name, owned, category, transitionId: '11', resolves: false });

  it('carries only owned statuses, each with the name Jira stores and the sample tag', async () => {
    const { t, run } = wf([st('10600', 'REQ IN', true, 'TODO'), st('10450', 'req in (TROD)', true)]);
    await run();
    const body = posts(t)[0]?.body as { statuses: Record<string, unknown>[] };
    expect(body.statuses).toEqual([
      { id: '10600', statusReference: 's0', name: 'REQ IN', statusCategory: 'TODO', description: SAMPLE_TAG },
      { id: '10450', statusReference: 's1', name: 'req in (TROD)', statusCategory: 'IN_PROGRESS', description: SAMPLE_TAG },
    ]);
  });

  it('a status the sample does not own (e.g. Jira\'s "Closed", 6) never reaches the write: no POST at all', async () => {
    const { t, run } = wf([st('10600', 'REQ IN', true, 'TODO'), st('6', 'Closed', false, 'DONE')]);
    await expect(run()).rejects.toMatchObject({ code: 'foreign_status' });
    expect(posts(t)).toEqual([]);
  });
});

describe('readStatus (removal reads a status before deleting it)', () => {
  it('returns name and description, or null when gone', async () => {
    const t = replay((r) => (r.path.endsWith('id=6') ? ok([{ id: '6', name: 'Closed', description: 'Finished.', statusCategory: 'DONE' }]) : ok([])));
    expect(await readStatus(t, '6')).toEqual({ id: '6', name: 'Closed', description: 'Finished.' });
    expect(t.calls[0]?.path).toBe('/rest/api/3/statuses?id=6');
    expect(await readStatus(t, '10600')).toBeNull();
    expect(await readStatus(replay(() => ({ status: 404, retryAfter: null, body: null })), '1')).toBeNull();
  });
});
