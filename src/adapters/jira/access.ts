import { groupRef, groupsToCount, signalReads, signalText, type RoleActors } from '../../domain/delivery/access-signal';
import type { BrowseScheme } from '../../domain/delivery/principals';
import type { ProjectId } from '../../domain/ids';
import { browseScheme } from './browse';
import { asArray, asString, isRecord, JiraError, jiraJson, type JiraTransport } from './http';

/**
 * The cheap reads behind the Teamwork Graph access signal (ADR-0034), as the app. Shapes recorded on
 * the dev site, 2026-12-17: `fixtures/jira/M4-11-*` (roles, group member total, application roles).
 * Every call goes through the caller's counting transport, so each keeps its timeout and `jira_call` line.
 */

/** `GET /project/{id}/role/{roleId}` → the role's user and group actors. */
export async function roleActors(jira: JiraTransport, projectId: ProjectId, roleId: string): Promise<RoleActors> {
  const body = await jiraJson(jira, { method: 'GET', path: `/rest/api/3/project/${projectId}/role/${encodeURIComponent(roleId)}` });
  const users: string[] = [];
  const groups: string[] = [];
  for (const a of asArray(isRecord(body) ? body.actors : undefined)) {
    if (!isRecord(a)) continue;
    const user = isRecord(a.actorUser) ? asString(a.actorUser.accountId) : null;
    const group = isRecord(a.actorGroup) ? a.actorGroup : null;
    if (user !== null) users.push(user);
    else if (group !== null) groups.push(groupRef(asString(group.groupId), asString(group.name)));
    // Any other actor type changes the text through its id, so an unknown actor still counts as a change.
    else if (typeof a.id === 'number' || typeof a.id === 'string') users.push(`actor:${String(a.id)}`);
  }
  return { users, groups };
}

/** `GET /group/member?…&maxResults=1` → `total` (active members). Jira's minimum page is 1. */
export async function groupTotal(jira: JiraTransport, ref: string): Promise<number> {
  const q = ref.startsWith('id:') ? `groupId=${encodeURIComponent(ref.slice(3))}` : `groupname=${encodeURIComponent(ref.slice(5))}`;
  const path = `/rest/api/3/group/member?${q}&maxResults=1`;
  const body = await jiraJson(jira, { method: 'GET', path });
  const total = isRecord(body) ? body.total : undefined;
  if (typeof total !== 'number') throw new JiraError('bad_response', 200, '/rest/api/3/group/member');
  return total;
}

/** `GET /applicationrole` → user count per application role key. */
export async function appRoleCounts(jira: JiraTransport): Promise<Map<string, number>> {
  const body = await jiraJson(jira, { method: 'GET', path: '/rest/api/3/applicationrole' });
  return new Map(asArray(body).flatMap((r): [string, number][] => {
    const key = isRecord(r) ? asString(r.key) : null;
    return key === null || !isRecord(r) || typeof r.userCount !== 'number' ? [] : [[key, r.userCount]];
  }));
}

/** `GET /project/{id}` → the lead's account ID (only read when a `projectLead` grant exists). */
export async function projectLead(jira: JiraTransport, projectId: ProjectId): Promise<string | null> {
  const body = await jiraJson(jira, { method: 'GET', path: `/rest/api/3/project/${projectId}` });
  return isRecord(body) && isRecord(body.lead) ? asString(body.lead.accountId) : null;
}

/** Per-pass memo: the application-role counts are site-wide, so one read serves every version. */
export interface SignalPass {
  appRoles?: Promise<Map<string, number>>;
}

export interface AccessSignal {
  readonly scheme: BrowseScheme;
  readonly text: string;
}

/** Reads the project's access inputs and returns their canonical text, plus the scheme for a re-list. */
export async function accessSignal(jira: JiraTransport, projectId: ProjectId, pass: SignalPass = {}): Promise<AccessSignal> {
  const scheme = await browseScheme(jira, projectId);
  const reads = signalReads(scheme);
  const roles = new Map<string, RoleActors>();
  for (const roleId of reads.roles) roles.set(roleId, await roleActors(jira, projectId, roleId));
  const groupTotals = new Map<string, number>();
  for (const ref of groupsToCount(reads, roles)) groupTotals.set(ref, await groupTotal(jira, ref));
  const apps = reads.appRoles ? await (pass.appRoles ??= appRoleCounts(jira)) : null;
  const lead = reads.lead ? await projectLead(jira, projectId) : null;
  return { scheme, text: signalText({ scheme, roles, groupTotals, appRoleCounts: apps, lead }) };
}
