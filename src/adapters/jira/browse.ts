import type { BrowseScheme, BrowseUser, Holder } from '../../domain/delivery/principals';
import type { ProjectId } from '../../domain/ids';
import { asArray, asString, isRecord, JiraError, jiraJson, type JiraTransport } from './http';

/**
 * Who can browse a project, read **as the app** for Teamwork Graph principals (ADR-0025 amended,
 * M3-06): the permission scheme's BROWSE_PROJECTS grants, whether an issue security scheme applies,
 * and the accounts Jira lists as holding BROWSE. Shapes: the scheme is recorded
 * (`fixtures/sample-schema/BL01-admin-role-before.json`); the other two are derived fixtures
 * (`fixtures/jira/M3-06-*`) until the live recording.
 */

export const BROWSE = 'BROWSE_PROJECTS';
/** Accounts per `user/permission/search` page (Jira's maximum). */
export const USERS_PAGE = 1000;

/** `GET /project/{id}/permissionscheme?expand=permissions` → the BROWSE grants. */
export async function browseGrants(jira: JiraTransport, projectId: ProjectId): Promise<Holder[]> {
  const body = await jiraJson(jira, { method: 'GET', path: `/rest/api/3/project/${projectId}/permissionscheme?expand=permissions` });
  return asArray(isRecord(body) ? body.permissions : undefined).flatMap((p): Holder[] => {
    if (!isRecord(p) || p.permission !== BROWSE || !isRecord(p.holder)) return [];
    const type = asString(p.holder.type);
    const parameter = asString(p.holder.parameter);
    const value = asString(p.holder.value);
    if (type === null) return [];
    return [{ type, ...(parameter === null ? {} : { parameter }), ...(value === null || value === parameter ? {} : { value }) }];
  });
}

/** `GET /project/{id}/issuesecuritylevelscheme`: 200 is a scheme, 404 is none; anything else throws. */
export async function hasIssueSecurity(jira: JiraTransport, projectId: ProjectId): Promise<boolean> {
  try {
    await jiraJson(jira, { method: 'GET', path: `/rest/api/3/project/${projectId}/issuesecuritylevelscheme` });
    return true;
  } catch (err: unknown) {
    if (err instanceof JiraError && err.code === 'not_found') return false;
    throw err;
  }
}

export async function browseScheme(jira: JiraTransport, projectId: ProjectId): Promise<BrowseScheme> {
  const [grants, issueSecurity] = await Promise.all([browseGrants(jira, projectId), hasIssueSecurity(jira, projectId)]);
  return { grants, issueSecurity };
}

/**
 * `GET /user/permission/search?permissions=BROWSE_PROJECTS&projectKey=` page by page, stopping after
 * `limit` accounts (the caller passes cap + 1, enough to tell "too many").
 */
export async function browseUsers(jira: JiraTransport, projectKey: string, limit: number): Promise<BrowseUser[]> {
  const out: BrowseUser[] = [];
  for (let startAt = 0; out.length < limit; startAt += USERS_PAGE) {
    const path = `/rest/api/3/user/permission/search?permissions=${BROWSE}&projectKey=${encodeURIComponent(projectKey)}&startAt=${startAt}&maxResults=${USERS_PAGE}`;
    const page = asArray(await jiraJson(jira, { method: 'GET', path }));
    for (const u of page) {
      if (!isRecord(u)) continue;
      const accountId = asString(u.accountId);
      if (accountId !== null) out.push({ accountId, accountType: asString(u.accountType) ?? '', active: u.active === true });
    }
    if (page.length < USERS_PAGE) break;
  }
  return out;
}

export interface ProjectInfo {
  readonly key: string;
  /** Issue type ID → name (the procedure's title). */
  readonly issueTypes: ReadonlyMap<string, string>;
}

/** `GET /project/{id}` (shape recorded in P7): the key for the user search and the link, and the work type names. */
export async function projectInfo(jira: JiraTransport, projectId: ProjectId): Promise<ProjectInfo> {
  const body = await jiraJson(jira, { method: 'GET', path: `/rest/api/3/project/${projectId}` });
  const key = isRecord(body) ? asString(body.key) : null;
  if (!isRecord(body) || key === null || key === '') throw new JiraError('bad_response', 200, `/rest/api/3/project/${projectId}`);
  const issueTypes = new Map(asArray(body.issueTypes).flatMap((t): [string, string][] => {
    const id = isRecord(t) ? asString(t.id) : null;
    const name = isRecord(t) ? asString(t.name) : null;
    return id === null || name === null ? [] : [[id, name]];
  }));
  return { key, issueTypes };
}

/** The site's base URL (`GET /serverInfo`): the document's `url`. */
export async function siteBaseUrl(jira: JiraTransport): Promise<string> {
  const body = await jiraJson(jira, { method: 'GET', path: '/rest/api/3/serverInfo' });
  const url = isRecord(body) ? asString(body.baseUrl) : null;
  if (url === null || !/^https:\/\/[^/\s]+$/.test(url.replace(/\/$/, ''))) throw new JiraError('bad_response', 200, '/rest/api/3/serverInfo');
  return url.replace(/\/$/, '');
}
