import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { parseSampleProperty } from '../../domain/sample/schema';
import { recorded } from '../../handlers/sample/jira.testkit';
import { AdminError, type WorkflowStatus, assignWorkflowScheme, ensureField, ensureProjectAdmin, ensureWorkflow, ensureWorkflowScheme, errorKeysOf, findFreeKey, getProjectProperty, pathTemplate, projectScreens, SAMPLE_TAG, send, type AdminRequest, type AdminResponse } from './admin';
import { deleteObject, deniedPermissions, issueStatus, searchSampleIssues, transitionsOf } from './sample-issues';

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

describe('ensureProjectAdmin (ADR-0030), replaying the BL-01 recording (BL01-admin-role-before.json)', () => {
  const FILE = 'BL01-admin-role-before.json';
  const site = (over: (r: AdminRequest) => AdminResponse | null = () => null) =>
    replay((r) => {
      const hit = over(r);
      if (hit !== null) return hit;
      if (r.path.includes('/permissionscheme?expand=permissions')) return from(FILE, 'GET', /permissionscheme/);
      if (r.path.endsWith('/roledetails?excludeConnectAddons=true')) return from(FILE, 'GET', /roledetails\?excludeConnectAddons=true$/);
      if (r.method === 'GET' && r.path.endsWith('/role/10002')) return from(FILE, 'GET', /role\/10002$/);
      if (r.method === 'POST' && r.path.endsWith('/role/10002')) return { status: 200, body: { id: 10002, actors: [] }, retryAfter: null };
      return null;
    });

  it("adds the user to Administrators (10002) by ID, never to the app accounts' role (10003) that also holds the grant", async () => {
    const t = site();
    expect(await ensureProjectAdmin(t, '10220', 'acc-01')).toBe('added');
    expect(t.calls.map((c) => `${c.method} ${c.path}`)).toEqual([
      'GET /rest/api/3/project/10220/permissionscheme?expand=permissions',
      'GET /rest/api/3/project/10220/roledetails?excludeConnectAddons=true',
      'GET /rest/api/3/project/10220/role/10002',
      'POST /rest/api/3/project/10220/role/10002',
    ]);
    expect(t.calls[3]?.body).toEqual({ user: ['acc-01'] });
    expect(t.calls.some((c) => c.path.includes('/role/10003'))).toBe(false);
  });

  it('writes nothing when the user is already an actor of the role (a rerun is idempotent)', async () => {
    const actor = { status: 200, retryAfter: null, body: { id: 10002, name: 'Administrators', actors: [{ id: 1, type: 'atlassian-user-role-actor', actorUser: { accountId: 'acc-01' } }] } };
    const t = site((r) => (r.method === 'GET' && r.path.endsWith('/role/10002') ? actor : null));
    expect(await ensureProjectAdmin(t, '10220', 'acc-01')).toBe('already');
    expect(t.calls.filter((c) => c.method === 'POST')).toEqual([]);
  });

  it('on the live project after a load (BL01-admin-role-after.json) the loader is an actor, so a rerun is already', async () => {
    const t = site((r) => (r.method === 'GET' && r.path.endsWith('/role/10002') ? from('BL01-admin-role-after.json', 'GET', /role\/10002$/) : null));
    expect(await ensureProjectAdmin(t, '10253', 'acc-01')).toBe('already');
    expect(t.calls.filter((c) => c.method === 'POST')).toEqual([]);
    const check = recorded('BL01-admin-role-after.json', 'POST', /permissions\/check$/).body as { projectPermissions: { permission: string; projects: number[] }[] };
    expect(check.projectPermissions.find((p) => p.permission === 'ADMINISTER_PROJECTS')?.projects).toEqual([10253]);
  });

  it('no_role when only a Connect or guest role holds ADMINISTER_PROJECTS: nothing is written', async () => {
    const onlyAddons = from(FILE, 'GET', /permissionscheme/);
    const body = onlyAddons.body as { permissions: { holder: { value?: string } }[] };
    const t = site((r) => (r.path.includes('/permissionscheme') ? { ...onlyAddons, body: { ...body, permissions: body.permissions.filter((g) => g.holder.value !== '10002') } } : null));
    expect(await ensureProjectAdmin(t, '10220', 'acc-01')).toBe('no_role');
    expect(t.calls.filter((c) => c.method === 'POST')).toEqual([]);
  });

  it('a refused write throws a forbidden AdminError (the caller logs it and goes on)', async () => {
    const t = site((r) => (r.method === 'POST' ? { status: 403, body: { errorMessages: ['no'] }, retryAfter: null } : null));
    await expect(ensureProjectAdmin(t, '10220', 'acc-01')).rejects.toMatchObject({ code: 'forbidden', status: 403 });
  });
});

describe('v1.0.4 sample robustness (ADR-0021 amendment 2026-12-22)', () => {
  const WF = 'Trodden sample workflow (TROD)';
  const SCHEME = 'Trodden sample workflow scheme (TROD)';
  // The recorded workflows/search page (T1.asUser.final.json), with its first workflow renamed to the sample's name.
  const workflowPage = (description: string): AdminResponse => {
    const r = from('T1.asUser.final.json', 'GET', /workflows\/search\?queryString=TSPK/);
    const body = structuredClone(r.body) as { values: Record<string, unknown>[] };
    body.values = body.values.slice(0, 1).map((v) => ({ ...v, name: WF, description }));
    return { ...r, body };
  };
  const schemePage = (description: string, defaultWorkflow = WF): AdminResponse => {
    const r = from('T1.asUser.final.json', 'GET', /workflowscheme\?/);
    const body = structuredClone(r.body) as { values: Record<string, unknown>[] };
    body.values = [...body.values, { ...body.values[0], id: 10999, name: SCHEME, description, defaultWorkflow, issueTypeMappings: { '10205': defaultWorkflow } }];
    return { ...r, body };
  };
  // The statuses the recorded workflow uses (10327 … 10332), as the sample would ensure them.
  const ensured = (ids: readonly string[]): WorkflowStatus[] => ids.map((id, i) => ({ id, name: `S${i}`, owned: true, category: 'IN_PROGRESS', transitionId: String(11 + 10 * i), resolves: i === ids.length - 1 }));
  const RECORDED = ['10327', '10328', '10329', '10330', '10331', '10332'];
  const OTHER = ['10513', '10514', '10515', '10516', '10517', '10518'];
  const withCreate = (page: AdminResponse) =>
    replay((r) => {
      if (r.method === 'GET') return page;
      const made = from('A2.asUser.run1.json', 'POST', /workflows\/create/);
      return r.path === '/rest/api/3/workflows/create' ? made : from('A3.asUser.run1.json', 'POST', /workflowscheme$/);
    });

  it('ensureWorkflow reuses a tagged same-name workflow only when it uses exactly the ensured statuses', async () => {
    expect(await ensureWorkflow(withCreate(workflowPage(SAMPLE_TAG)), WF, ensured(RECORDED), null)).toMatchObject({ name: WF, created: false });
  });

  it('a tagged leftover on other statuses (the one-atlas-twia site) is left alone: "<name> 2" is created on the ensured statuses', async () => {
    const t = withCreate(workflowPage(SAMPLE_TAG));
    expect(await ensureWorkflow(t, WF, ensured(OTHER), null)).toMatchObject({ name: `${WF} 2`, created: true });
    const create = t.calls.find((c) => c.path === '/rest/api/3/workflows/create')?.body as { statuses: { id: string }[]; workflows: { name: string }[] };
    expect(create.workflows[0]?.name).toBe(`${WF} 2`);
    expect(create.statuses.map((x) => x.id)).toEqual(OTHER);
  });

  it('an untagged same-name workflow is never reused or written: "<name> 2" is created', async () => {
    const t = withCreate(workflowPage("Someone else's workflow"));
    expect(await ensureWorkflow(t, WF, ensured(RECORDED), null)).toMatchObject({ name: `${WF} 2`, created: true });
    expect(t.calls.filter((c) => c.method !== 'GET').map((c) => c.path)).toEqual(['/rest/api/3/workflows/create']);
  });

  it('ensureWorkflowScheme reuses a tagged scheme only when it maps to the ensured workflow; otherwise "<name> 2" is created', async () => {
    expect(await ensureWorkflowScheme(withCreate(schemePage(SAMPLE_TAG)), SCHEME, WF, '10205')).toEqual({ id: '10999', name: SCHEME, created: false });
    const leftover = withCreate(schemePage(SAMPLE_TAG));
    expect(await ensureWorkflowScheme(leftover, SCHEME, `${WF} 2`, '10205')).toMatchObject({ name: `${SCHEME} 2`, created: true });
    expect(leftover.calls.find((c) => c.method === 'POST')?.body).toMatchObject({ name: `${SCHEME} 2`, defaultWorkflow: `${WF} 2`, issueTypeMappings: { '10205': `${WF} 2` } });
    const foreign = withCreate(schemePage('classic'));
    expect(await ensureWorkflowScheme(foreign, SCHEME, WF, '10205')).toMatchObject({ name: `${SCHEME} 2`, created: true });
  });

  it('transitionsOf maps target status → transition ID from the recorded A5 list (asApp)', async () => {
    const t = replay(() => from('A5.asApp.run3.json', 'GET', /transitions$/));
    expect(Object.fromEntries(await transitionsOf(t, '66400'))).toEqual({ '10339': '11', '10340': '21', '10341': '31', '10342': '41', '10343': '51', '10344': '61' });
  });

  it('deniedPermissions counts only an explicit havePermission: false (the recorded P6 shapes)', async () => {
    const p6 = (file: string): AdminResponse => {
      const raw = JSON.parse(readFileSync(join('fixtures/jira', file), 'utf8')) as { status: number; body: unknown };
      return { status: raw.status, body: raw.body, retryAfter: null };
    };
    expect([...(await deniedPermissions(replay(() => p6('P6-mypermissions-browse-denied.json')), '10202', ['BROWSE_PROJECTS', 'EDIT_ISSUES']))]).toEqual(['BROWSE_PROJECTS']);
    expect([...(await deniedPermissions(replay(() => p6('P6-mypermissions-browse-granted.json')), '10202', ['BROWSE_PROJECTS', 'EDIT_ISSUES']))]).toEqual([]);
  });

  it('pathTemplate drops the query and every ID; errorKeysOf keeps field-ID keys and never a message', () => {
    expect(pathTemplate('/rest/api/3/issue/66400/transitions')).toBe('/rest/api/3/issue/{id}/transitions');
    expect(pathTemplate('/rest/api/3/mypermissions?projectId=10202&permissions=EDIT_ISSUES')).toBe('/rest/api/3/mypermissions');
    expect(pathTemplate('/rest/api/3/field/customfield_10877/context/10100/option')).toBe('/rest/api/3/field/{id}/context/{id}/option');
    expect(pathTemplate('/rest/api/3/project/TROD')).toBe('/rest/api/3/project/{id}');
    const a5 = recorded('A5.asApp.run3.json', 'POST', /transitions$/).body;
    expect(errorKeysOf(a5)).toEqual(['customfield_10877']);
    expect(errorKeysOf({ errors: { "Field 'x' is bad": 'y' } })).toEqual([]);
    expect(errorKeysOf(null)).toEqual([]);
  });

  it('send carries the error keys on the AdminError (status 400)', async () => {
    const a5 = recorded('A5.asApp.run3.json', 'POST', /transitions$/);
    await expect(send(replay(() => ({ status: a5.status, body: a5.body, retryAfter: null })), { method: 'POST', path: '/rest/api/3/issue/1/transitions' })).rejects.toMatchObject({ code: 'jira_error', status: 400, errorKeys: ['customfield_10877'] });
  });
});
