import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { parseSampleProperty } from '../../domain/sample/schema';
import { recorded } from '../../handlers/sample/jira.testkit';
import { AdminError, assignWorkflowScheme, ensureField, ensureStatuses, findFreeKey, getProjectProperty, projectScreens, send, type AdminRequest, type AdminResponse } from './admin';
import { deleteObject, issueStatus, searchSampleIssues } from './sample-issues';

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

describe('shapes recorded on the M2-04 live run (fixtures/sample-schema/M2-04-*.json)', () => {
  const live = (name: string): AdminResponse => {
    const raw = JSON.parse(readFileSync(join('fixtures/sample-schema', name), 'utf8')) as { status: number; body: unknown };
    return { status: raw.status, body: raw.body, retryAfter: null };
  };

  it('the project property parses back to the schema the load wrote (adopt reads it)', async () => {
    const t = replay(() => live('M2-04-project-property.json'));
    const prop = parseSampleProperty(await getProjectProperty(t, '10218', 'trodden.sample'));
    expect(prop?.schema?.statusIds.done).toBe('10002');
    expect(prop?.objects.map((o) => o.kind)).toContain('workflowscheme');
  });

  it('search with properties gives the seed index; issue status and the scheme read-back parse', async () => {
    // Page 1 is the recording (it carries a cursor); the next page is the last, empty one.
    const search = replay((r) => ((r.body as { nextPageToken?: string }).nextPageToken === undefined ? live('M2-04-search-properties.json') : { status: 200, retryAfter: null, body: { issues: [], isLast: true } }));
    expect(await searchSampleIssues(search, '10218', 'trodden-sample', 'trodden.seed')).toEqual([{ issueId: '66484', statusId: '10002', resolved: true, index: 0 }]);
    expect(await issueStatus(replay(() => live('M2-04-issue-status.json')), '66484')).toBe('10002');
    const scheme = replay(() => live('M2-04-workflowscheme-project.json'));
    await assignWorkflowScheme(scheme, '10218', '10229');
    expect(scheme.calls.map((c) => c.method)).toEqual(['GET']);
  });

  it('a tagged field with its recorded options is reused without a write (resume / reinstall)', async () => {
    const t = replay((r) => {
      if (r.path.includes('/option')) return live('M2-04-context-options.json');
      if (r.path.endsWith('/context')) return { status: 200, retryAfter: null, body: { values: [{ id: '11126' }] } };
      if (r.path.startsWith('/rest/api/3/field/search')) return { status: 200, retryAfter: null, body: { values: [{ id: 'customfield_10891', name: 'Team', description: 'Created by Trodden for its sample workspace (trodden-sample). Fictional data.', schema: { custom: 'com.atlassian.jira.plugin.system.customfieldtypes:select' } }] } };
      return null;
    });
    const team = await ensureField(t, { name: 'Team', kind: 'select', options: ['Support', 'Finance', 'Finance approvals', 'Legal ops'] }, new Set(['x']));
    expect(team).toEqual({ id: 'customfield_10891', created: false, options: { Support: '10650', Finance: '10651', 'Finance approvals': '10652', 'Legal ops': '10653' } });
    expect(t.calls.some((c) => c.method === 'POST' && c.path.includes('/option'))).toBe(false);
  });
});
