import { parseAccountId, type AccountId, type ProjectId } from '../../domain/ids';
import { asArray, asString, isRecord, JiraError, jiraJson, type JiraTransport } from './http';

/**
 * People who can own a procedure (M2-08 owner picker): `GET /rest/api/3/user/assignable/search` for the
 * context project, as the user (needs `read:jira-user`). The recording shows app accounts in the
 * result (`accountType: "app"`), so only active human accounts are kept. Display names are returned
 * here because the picker assigns a person (the one exception in docs/design/README.md); nothing
 * stores them (ADR-0026).
 */
export const USER_SEARCH_MAX = 10;
export const USER_QUERY_MAX = 64;

export interface UserOption {
  readonly accountId: AccountId;
  readonly displayName: string;
}

export async function searchAssignable(transport: JiraTransport, projectId: ProjectId, query: string): Promise<UserOption[]> {
  const q = query.trim().slice(0, USER_QUERY_MAX);
  const params = new URLSearchParams({ project: projectId, maxResults: String(USER_SEARCH_MAX * 2) });
  if (q !== '') params.set('query', q);
  const path = `/rest/api/3/user/assignable/search?${params.toString()}`;
  const body = await jiraJson(transport, { method: 'GET', path });
  if (!Array.isArray(body)) throw new JiraError('bad_response', 200, '/rest/api/3/user/assignable/search');
  return asArray(body)
    .flatMap((u) => {
      if (!isRecord(u) || u.accountType !== 'atlassian' || u.active !== true) return [];
      const accountId = parseAccountId(asString(u.accountId));
      const name = asString(u.displayName);
      return accountId === null || name === null ? [] : [{ accountId, displayName: name.length > 120 ? `${name.slice(0, 119)}…` : name }];
    })
    .slice(0, USER_SEARCH_MAX);
}
