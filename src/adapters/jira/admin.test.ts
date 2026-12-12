import { describe, expect, it, vi } from 'vitest';
import { recorded } from '../../handlers/sample/jira.testkit';
import { AdminError, ensureField, ensureStatuses, findFreeKey, projectScreens, send, type AdminRequest, type AdminResponse } from './admin';
import { deleteObject } from './sample-issues';

vi.mock('@forge/api', () => ({ default: {}, assumeTrustedRoute: (p: string) => p }));

const replay = (route: (r: AdminRequest) => AdminResponse | null) => {
  const calls: AdminRequest[] = [];
  const t = (r: AdminRequest): Promise<AdminResponse> => {
    calls.push(r);
    const hit = route(r);
    return hit === null ? Promise.reject(new Error(`no route ${r.method} ${r.path}`)) : Promise.resolve(hit);
  };
  return Object.assign(t, { calls });
};
const from = (file: string, method: string, path: RegExp, nth = 0): AdminResponse => {
  const r = recorded(file, method, path, nth);
  return { status: r.status, body: r.body, retryAfter: null };
};

describe('Jira admin adapter (replaying M0-02)', () => {
  it('findFreeKey: 404 is free (S1 probe), 200 is taken', async () => {
    const t = replay((r) => (r.path.endsWith('/TROD') ? { status: 200, body: {}, retryAfter: null } : from('S1.asUser.run1.json', 'GET', /project\//)));
    expect(await findFreeKey(t, ['TROD', 'TROD2'])).toBe('TROD2');
  });

  it("projectScreens records only the project's own schemes (named '<KEY>: …')", async () => {
    const t = replay((r) => {
      if (r.path.includes('issuetypescreenscheme/project')) return from('S3.asUser.run1.json', 'GET', /issuetypescreenscheme\/project/);
      if (r.path.includes('mapping')) return from('S3.asUser.run1.json', 'GET', /mapping/);
      return from('S3.asUser.run1.json', 'GET', /screenscheme\?id=/);
    });
    expect(await projectScreens(t, '10202', 'TRODSPK')).toEqual({ issueTypeScreenSchemeId: '10202', screenSchemeIds: ['10306'], screenIds: ['10431'] });
    expect(await projectScreens(t, '10202', 'TROD')).toEqual({ issueTypeScreenSchemeId: null, screenSchemeIds: [], screenIds: ['10431'] });
  });

  it('ensureField reuses a tagged field of the same type, but never one a sample removed', async () => {
    const tagged = { status: 200, retryAfter: null, body: { values: [{ id: 'customfield_10900', name: 'Amount', description: 'x (trodden-sample) y', schema: { custom: 'com.atlassian.jira.plugin.system.customfieldtypes:float' } }] } };
    const t = replay((r) => (r.method === 'GET' ? tagged : from('S2.asUser.run1.json', 'POST', /^\/rest\/api\/3\/field$/)));
    expect(await ensureField(t, { name: 'Amount', kind: 'number', options: [] })).toEqual({ id: 'customfield_10900', options: {}, created: false });
    expect(await ensureField(t, { name: 'Amount', kind: 'number', options: [] }, new Set(['customfield_10900']))).toEqual({ id: 'customfield_10840', options: {}, created: true });
  });

  it('ensureStatuses reuses an existing global status by name and creates only the rest', async () => {
    const t = replay((r) => {
      if (r.method === 'GET') return { status: 200, retryAfter: null, body: { values: r.path.includes('Done') ? [{ id: '10001', name: 'Done', statusCategory: 'DONE' }] : [] } };
      return { status: 200, retryAfter: null, body: [{ id: '10500', name: 'Received', statusCategory: 'TODO' }] };
    });
    const out = await ensureStatuses(t, [{ name: 'Received', category: 'TODO' }, { name: 'Done', category: 'DONE' }]);
    expect(out).toEqual([{ id: '10500', category: 'TODO', created: true }, { id: '10001', category: 'DONE', created: false }]);
    expect(t.calls.filter((c) => c.method === 'POST')[0]?.body).toMatchObject({ scope: { type: 'GLOBAL' }, statuses: [{ name: 'Received' }] });
  });

  it('errors carry a code and Retry-After, never the body', async () => {
    const t = replay(() => ({ status: 429, retryAfter: 12, body: { secret: 'issue text' } }));
    const err = await send(t, { method: 'GET', path: '/rest/api/3/issuetype' }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(AdminError);
    expect(err).toMatchObject({ code: 'rate_limited', status: 429, retryAfter: 12 });
    expect(String(err)).not.toContain('issue text');
  });

  it('deleteObject: recorded 204 / 200 task are deleted, 404 is gone, 400 is kept', async () => {
    const field = replay(() => from('T1.asUser.run1.json', 'DELETE', /field\/customfield/));
    expect(await deleteObject(field, 'field', 'customfield_10840')).toBe('deleted');
    const project = replay(() => from('T1.asUser.run1.json', 'DELETE', /project\//));
    expect(await deleteObject(project, 'project', '10202')).toBe('deleted');
    expect(project.calls[0]?.path).toBe('/rest/api/3/project/10202?enableUndo=false');
    expect(await deleteObject(replay(() => ({ status: 404, body: null, retryAfter: null })), 'status', '1')).toBe('gone');
    expect(await deleteObject(replay(() => ({ status: 400, body: null, retryAfter: null })), 'status', '1')).toBe('kept');
  });
});
