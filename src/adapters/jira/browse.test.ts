import { describe, expect, it, vi } from 'vitest';
import schemeRecording from '../../../fixtures/sample-schema/BL01-admin-role-before.json';
import { browseScheme, browseUsers, projectInfo, siteBaseUrl, USERS_PAGE } from './browse';
import { replay, type Recorded } from './replay';
import type { ProjectId } from '../../domain/ids';

vi.mock('@forge/api', () => ({ default: {}, assumeTrustedRoute: (p: string) => p }));

const P = '10214' as ProjectId;
const SCHEME: Recorded = { status: 200, body: schemeRecording.calls.find((c) => c.path.includes('/permissionscheme'))?.body };

describe('audience reads as the app (M3-06)', () => {
  it('BROWSE grants from the recorded scheme; no issue security on a 404', async () => {
    const jira = replay(
      (r) => (r.path === `/rest/api/3/project/${P}/permissionscheme?expand=permissions` ? SCHEME : null),
      (r) => (r.path === `/rest/api/3/project/${P}/issuesecuritylevelscheme` ? 'M3-06-issuesecuritylevelscheme-none.json' : null),
    );
    const s = await browseScheme(jira, P);
    expect(s.issueSecurity).toBe(false);
    expect(s.grants).toEqual([{ type: 'applicationRole' }, { type: 'projectRole', parameter: '10003' }, { type: 'projectRole', parameter: '10002' }, { type: 'projectRole', parameter: '10186' }, { type: 'user', parameter: 'acc-14' }]);
  });

  it('a 200 issue security scheme is issue security; a 403 there throws (never read as "none")', async () => {
    const set = replay((r) => (r.path.endsWith('/permissionscheme?expand=permissions') ? SCHEME : 'M3-06-issuesecuritylevelscheme-set.json'));
    expect((await browseScheme(set, P)).issueSecurity).toBe(true);
    const denied = replay((r) => (r.path.endsWith('/permissionscheme?expand=permissions') ? SCHEME : { status: 403, body: {} }));
    await expect(browseScheme(denied, P)).rejects.toMatchObject({ code: 'forbidden' });
  });

  it('pages the user search by 1000 and stops once past the limit', async () => {
    const page = (start: number, n: number) => Array.from({ length: n }, (_, i) => ({ accountId: `acc-${start + i}`, accountType: 'atlassian', active: true }));
    const jira = replay((r) => {
      const start = Number(/startAt=(\d+)/.exec(r.path)?.[1]);
      return { status: 200, body: start === 0 ? page(0, USERS_PAGE) : page(start, 3) };
    });
    expect(await browseUsers(jira, 'TROD', 5000)).toHaveLength(USERS_PAGE + 3);
    expect(jira.calls.map((c) => c.path)).toEqual([
      '/rest/api/3/user/permission/search?permissions=BROWSE_PROJECTS&projectKey=TROD&startAt=0&maxResults=1000',
      '/rest/api/3/user/permission/search?permissions=BROWSE_PROJECTS&projectKey=TROD&startAt=1000&maxResults=1000',
    ]);
    const capped = replay(() => ({ status: 200, body: page(0, USERS_PAGE) }));
    await browseUsers(capped, 'TROD', 501);
    expect(capped.calls).toHaveLength(1);
  });

  it('project key and work type names (recorded P7), and the site base URL', async () => {
    const info = await projectInfo(replay(() => 'P7-project-without-browse-as-site-admin.json'), P);
    expect(info.key).toBe('TRODJRX');
    expect(info.issueTypes.get('10002')).toBe('Task');
    expect(await siteBaseUrl(replay(() => 'M3-06-serverinfo.json'))).toBe('https://example.atlassian.net');
    await expect(siteBaseUrl(replay(() => ({ status: 200, body: { baseUrl: 'javascript:alert(1)' } })))).rejects.toMatchObject({ code: 'bad_response' });
  });
});
