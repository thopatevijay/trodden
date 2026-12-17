import { describe, expect, it, vi } from 'vitest';
import type { ProjectId } from '../../domain/ids';
import { accessSignal, appRoleCounts, groupTotal, roleActors, type SignalPass } from './access';
import { callCost, endpointClass } from './points';
import { fixture, replay, type Route } from './replay';

vi.mock('@forge/api', () => ({ default: {}, assumeTrustedRoute: (p: string) => p }));

/** TROD on the dev site, recorded 2026-12-17 (fixtures/jira/M4-11-*, M3-06-*). */
const P = '10265' as ProjectId;
const ROLE: Record<string, string> = { '10002': 'M4-11-role-administrators.json', '10003': 'M4-11-role-addons.json', '10186': 'M4-11-role-member.json' };
const trodRoutes: Route[] = [
  (r) => (r.path === `/rest/api/3/project/${P}/permissionscheme?expand=permissions` ? 'M3-06-permissionscheme.json' : null),
  (r) => (r.path === `/rest/api/3/project/${P}/issuesecuritylevelscheme` ? 'M3-06-issuesecuritylevelscheme-none.json' : null),
  (r) => ROLE[/^\/rest\/api\/3\/project\/10265\/role\/(\d+)$/.exec(r.path)?.[1] ?? ''] ?? null,
  (r) => (r.path === '/rest/api/3/applicationrole' ? 'M4-11-applicationrole.json' : null),
];

describe('access signal reads as the app (ADR-0034), on the recorded TROD shapes', () => {
  it('role actors: account IDs from user actors', async () => {
    expect(await roleActors(replay(...trodRoutes), P, '10002')).toEqual({ users: ['acc-01'], groups: [] });
    expect((await roleActors(replay(...trodRoutes), P, '10003')).users).toHaveLength(12);
    expect(await roleActors(replay(...trodRoutes), P, '10186')).toEqual({ users: [], groups: [] });
  });

  it('a group actor is read by its ID', async () => {
    const jira = replay(() => ({ status: 200, body: { id: 10002, actors: [{ id: 1, type: 'atlassian-group-role-actor', actorGroup: { name: 'site-admins', groupId: 'g-1' } }] } }));
    expect(await roleActors(jira, P, '10002')).toEqual({ users: [], groups: ['id:g-1'] });
  });

  it('group member total from one 1-item page, by ID or by name', async () => {
    const jira = replay(() => 'M4-11-group-member-total.json');
    expect(await groupTotal(jira, 'id:grp-04')).toBe(11);
    expect(await groupTotal(jira, 'name:site admins')).toBe(11);
    expect(jira.calls.map((c) => c.path)).toEqual(['/rest/api/3/group/member?groupId=grp-04&maxResults=1', '/rest/api/3/group/member?groupname=site%20admins&maxResults=1']);
  });

  it('application role user counts', async () => {
    expect([...(await appRoleCounts(replay(...trodRoutes)))]).toEqual([['jira-customer-service', 14], ['jira-product-discovery', 11], ['jira-servicedesk', 16], ['jira-software', 16]]);
  });

  it('the signal makes no user search and no project read for the sample scheme; app roles are read once per pass', async () => {
    const jira = replay(...trodRoutes);
    const pass: SignalPass = {};
    const a = await accessSignal(jira, P, pass);
    const b = await accessSignal(jira, P, pass);
    expect(a.text).toBe(b.text);
    const paths = jira.calls.map((c) => c.path);
    expect(paths.filter((p) => p.includes('/user/permission/search'))).toEqual([]);
    expect(paths.filter((p) => p === `/rest/api/3/project/${P}`)).toEqual([]);
    expect(paths.filter((p) => p === '/rest/api/3/applicationrole')).toHaveLength(1);
  });

  it('costs 9 points lean and 35 with authors per version, plus 5 per pass (the ADR-0034 figures)', async () => {
    const jira = replay(...trodRoutes);
    await accessSignal(jira, P, {});
    const cost = (path: string, perPass: boolean) => {
      const route = trodRoutes.map((r) => r({ method: 'GET', path })).find((x) => x !== null);
      const rec = typeof route === 'string' ? fixture(route) : null;
      const c = callCost(endpointClass(path), rec?.status === 200 ? rec.body : undefined);
      return { perPass, lean: c.points, authors: c.pointsAuthors };
    };
    const costs = jira.calls.map((c) => cost(c.path, c.path === '/rest/api/3/applicationrole'));
    const sum = (xs: typeof costs, k: 'lean' | 'authors') => xs.reduce((n, x) => n + x[k], 0);
    const perVersion = costs.filter((c) => !c.perPass);
    expect([sum(perVersion, 'lean'), sum(perVersion, 'authors')]).toEqual([9, 35]);
    expect(sum(costs.filter((c) => c.perPass), 'lean')).toBe(5);
  });
});
