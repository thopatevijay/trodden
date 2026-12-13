import { canBrowse, isProjectAdmin, isSiteAdmin, type PermissionOptions } from '../adapters/permissions';
import type { ProjectId } from '../domain/ids';
import { contextIds, type ContextIds, type ResolverRequest } from './context';

/**
 * Server-side guards (ADR-0011). Every resolver is wrapped by one. No access returns exactly the
 * same response as a missing object (STRIDE "information disclosure"): it never says the object
 * exists, and never names an owner or any account.
 */

export type NotFound = { readonly ok: false; readonly error: 'not_found' };
export const NOT_FOUND: NotFound = Object.freeze({ ok: false, error: 'not_found' });

/** The response for a missing object; byte-identical to the forbidden one. */
export function notFound(): NotFound {
  return NOT_FOUND;
}

/** A permission set, so tests can replace the adapter. */
export interface Permissions {
  canBrowse(projectIds: readonly ProjectId[]): Promise<Set<ProjectId>>;
  isProjectAdmin(projectId: ProjectId): Promise<boolean>;
  isSiteAdmin(): Promise<boolean>;
}

export function userPermissions(options: PermissionOptions = {}): Permissions {
  return {
    canBrowse: (ids) => canBrowse(ids, options),
    isProjectAdmin: (id) => isProjectAdmin(id, options),
    isSiteAdmin: () => isSiteAdmin(options),
  };
}

/** The user may browse the context project. */
export async function requireBrowse(ctx: ContextIds, perms: Permissions = userPermissions()): Promise<boolean> {
  if (ctx.accountId === null || ctx.projectId === undefined) return false;
  return (await perms.canBrowse([ctx.projectId])).has(ctx.projectId);
}

/** The user may browse and administer the context project. */
export async function requireProjectAdmin(ctx: ContextIds, perms: Permissions = userPermissions()): Promise<boolean> {
  if (!(await requireBrowse(ctx, perms)) || ctx.projectId === undefined) return false;
  return perms.isProjectAdmin(ctx.projectId);
}

/** The user is a Jira administrator. */
export async function requireSiteAdmin(ctx: ContextIds, perms: Permissions = userPermissions()): Promise<boolean> {
  if (ctx.accountId === null) return false;
  return perms.isSiteAdmin();
}

/**
 * The user may browse the context project and start discovery there: a project admin or a Jira admin
 * (ADR-0011 amendment, owner decision on #15).
 */
export async function requireDiscoveryStarter(ctx: ContextIds, perms: Permissions = userPermissions()): Promise<boolean> {
  if (!(await requireBrowse(ctx, perms)) || ctx.projectId === undefined) return false;
  return (await perms.isProjectAdmin(ctx.projectId)) || perms.isSiteAdmin();
}

/**
 * The request names an issue in the context project (ADR-0011 amendment, M2-12). This is **not** the
 * BROWSE check: a resolver behind it must read that issue as the user before it answers, and must turn
 * a 401/403/404 (Jira's answer to a user without Browse) into "not found". Only `panel.get` uses it,
 * so the issue panel makes one Jira call instead of two.
 */
export async function requireIssueContext(ctx: ContextIds): Promise<boolean> {
  return Promise.resolve(ctx.accountId !== null && ctx.projectId !== undefined && ctx.issueId !== undefined);
}

export type Policy = 'browse' | 'project_admin' | 'site_admin' | 'discovery_starter' | 'issue_browse';
const REQUIRE: Readonly<Record<Policy, (ctx: ContextIds, perms: Permissions) => Promise<boolean>>> = {
  browse: requireBrowse,
  project_admin: requireProjectAdmin,
  site_admin: requireSiteAdmin,
  discovery_starter: requireDiscoveryStarter,
  issue_browse: requireIssueContext,
};

/** Marks a guarded resolver; the resolver-map test asserts every resolver carries it. */
export const GUARD = Symbol('trodden.guard');

export type GuardedResolver<R> = ((req: ResolverRequest) => Promise<R | NotFound>) & { readonly [GUARD]: Policy };

/**
 * The denial for install-wide settings (M2-06 kill switch): no object exists to hide there, so a
 * non-admin gets an explicit 403. Object reads keep `NOT_FOUND`.
 */
export type Forbidden = { readonly ok: false; readonly error: 'forbidden'; readonly status: 403 };
export const FORBIDDEN: Forbidden = Object.freeze({ ok: false, error: 'forbidden', status: 403 });

/** Wraps a resolver: it runs only when `policy` holds for the context IDs, else `denied` (`NOT_FOUND` by default). */
export function guarded<R>(policy: Policy, handler: (req: ResolverRequest, ctx: ContextIds) => Promise<R> | R, perms?: () => Permissions, denied: R | NotFound = NOT_FOUND): GuardedResolver<R> {
  const run = async (req: ResolverRequest): Promise<R | NotFound> => {
    const ctx = contextIds(req);
    const allowed = await REQUIRE[policy](ctx, perms === undefined ? userPermissions() : perms());
    return allowed ? handler(req, ctx) : denied;
  };
  return Object.assign(run, { [GUARD]: policy });
}
