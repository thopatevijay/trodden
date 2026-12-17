/**
 * Teamwork Graph principals (ADR-0025, amended 2026-12-14 by M3-06). A document is visible in Rovo
 * search only to its principals. M0-06 measured that Atlassian group IDs and project roles grant
 * nothing, so the principals are one `USER` per account that holds BROWSE_PROJECTS on the project.
 * The project's BROWSE grants decide whether that list can mirror access at all; when it can't, the
 * procedure is not published and the reason is shown. Pure: the caller reads the scheme and the users.
 */

/** A permission-scheme holder as Jira returns it (`permissions[].holder`). */
export interface Holder {
  readonly type: string;
  readonly parameter?: string;
  /** The holder's ID form (a group's ID, where `parameter` is its name). */
  readonly value?: string;
}

/** The project's BROWSE_PROJECTS grants and whether it has an issue security scheme. */
export interface BrowseScheme {
  readonly grants: readonly Holder[];
  readonly issueSecurity: boolean;
}

/** An account Jira lists as holding BROWSE on the project. */
export interface BrowseUser {
  readonly accountId: string;
  readonly accountType: string;
  readonly active: boolean;
}

export const UNPUBLISHABLE_REASONS = ['anyone', 'issue_security', 'role_on_issue', 'unknown_holder', 'too_many_users'] as const;
export type UnpublishableReason = (typeof UNPUBLISHABLE_REASONS)[number];

/** The most `USER` principals one document carries (ADR-0025 amendment). */
export const USER_CAP = 500;

/** Holders whose members `user/permission/search` lists exactly: mirrored by `USER` principals. */
const MIRRORED = new Set(['group', 'projectRole', 'user', 'projectLead', 'applicationRole']);
/** Holders that grant BROWSE per work item: a project-wide list can't mirror them. */
const ON_ISSUE = new Set(['reporter', 'assignee', 'reporterWithCreatePermission', 'assigneeWithAssignablePermission', 'userCustomField', 'groupCustomField']);

export type Principal = { readonly type: 'USER'; readonly atlassianAccountId: string };

export type Audience = { readonly principals: readonly Principal[] } | { readonly unpublishable: UnpublishableReason };

/** Why the scheme can't be mirrored, or null when it can. The first matching reason wins, in enum order. */
export function schemeReason(s: BrowseScheme): UnpublishableReason | null {
  if (s.grants.some((h) => h.type === 'anyone')) return 'anyone';
  if (s.issueSecurity) return 'issue_security';
  if (s.grants.some((h) => ON_ISSUE.has(h.type))) return 'role_on_issue';
  if (s.grants.some((h) => !MIRRORED.has(h.type))) return 'unknown_holder';
  return null;
}

/** Active human accounts, deduplicated and sorted, so the same access always gives the same list. */
export function humanAccounts(users: readonly BrowseUser[]): string[] {
  const ids = users.filter((u) => u.active && u.accountType === 'atlassian' && u.accountId !== '').map((u) => u.accountId);
  return [...new Set(ids)].sort();
}

/**
 * The document's audience. `users` is what Jira lists as holding BROWSE; it is read only when the
 * scheme is mirrorable, so the caller may pass `null` for an unmirrorable scheme.
 */
export function mapPrincipals(s: BrowseScheme, users: readonly BrowseUser[] | null, cap: number = USER_CAP): Audience {
  const reason = schemeReason(s);
  if (reason !== null) return { unpublishable: reason };
  const ids = humanAccounts(users ?? []);
  if (ids.length === 0) return { unpublishable: 'unknown_holder' };
  if (ids.length > cap) return { unpublishable: 'too_many_users' };
  return { principals: ids.map((atlassianAccountId) => ({ type: 'USER', atlassianAccountId })) };
}

/** The grants as a stable list of `type:parameter`, for the audience fingerprint. */
export function grantKeys(s: BrowseScheme): string[] {
  return [...new Set(s.grants.map((h) => `${h.type}:${h.parameter ?? ''}`))].sort();
}

/**
 * What the fingerprint covers: the account IDs when publishable, else the reason, the grants and
 * the issue-security flag. Equal text means nothing to republish.
 */
export function audienceText(s: BrowseScheme, a: Audience): string {
  return 'principals' in a
    ? `users|${a.principals.map((p) => p.atlassianAccountId).join(',')}`
    : `unpublishable|${a.unpublishable}|${grantKeys(s).join(',')}|${s.issueSecurity ? 1 : 0}`;
}
