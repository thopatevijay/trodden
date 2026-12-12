import { forgeKvs, getProcedureSettings, setShowNames, type KeyValueStore } from '../../adapters/kvs/store';
import type { ClientOptions } from '../../adapters/sql/client';
import { findProcedureInProject, type ProcedureOwner } from '../../adapters/sql/procedure';
import { parseProcedureId } from '../../domain/ids';
import type { ContextIds, ResolverRequest } from '../context';
import { guarded, notFound, userPermissions, type GuardedResolver, type NotFound, type Permissions } from '../guard';

/**
 * Per-procedure "Show names" (ADR-0026): off by default. Read by anyone who can browse the project;
 * changed only by the procedure owner or a project admin (ADR-0011).
 *
 * IDs: the account and project come only from `req.context`. The payload's `procedureId` is just a
 * selector, matched **inside the context project**; any other payload ID (accountId, projectId,
 * ownerAccountId) is ignored. No access and no such procedure give the same `not_found`.
 */

export interface SettingsDeps {
  readonly perms?: () => Permissions;
  readonly store?: KeyValueStore;
  readonly client?: ClientOptions;
}

export type ShowNamesResult = { readonly ok: true; readonly showNames: boolean } | { readonly ok: false; readonly error: 'bad_request' };

async function procedureFor(req: ResolverRequest, ctx: ContextIds, client: ClientOptions): Promise<ProcedureOwner | null> {
  const id = parseProcedureId((req.payload as { procedureId?: unknown } | undefined)?.procedureId);
  if (id === null || ctx.projectId === undefined) return null;
  return findProcedureInProject(id, ctx.projectId, client);
}

export function settingsResolvers(deps: SettingsDeps = {}): Record<'settings.getShowNames' | 'settings.setShowNames', GuardedResolver<unknown>> {
  const { perms = userPermissions, store = forgeKvs, client = {} } = deps;

  const get = guarded('browse', async (req, ctx): Promise<ShowNamesResult | NotFound> => {
    const p = await procedureFor(req, ctx, client);
    if (p === null) return notFound();
    return { ok: true, showNames: (await getProcedureSettings(p.id, store)).showNames };
  }, perms);

  const set = guarded('browse', async (req, ctx): Promise<ShowNamesResult | NotFound> => {
    const p = await procedureFor(req, ctx, client);
    if (p === null || ctx.accountId === null || ctx.projectId === undefined) return notFound();
    const isOwner = p.ownerAccountId !== null && p.ownerAccountId === ctx.accountId;
    if (!isOwner && !(await perms().isProjectAdmin(ctx.projectId))) return notFound();
    const value = (req.payload as { showNames?: unknown } | undefined)?.showNames;
    if (typeof value !== 'boolean') return { ok: false, error: 'bad_request' };
    return { ok: true, showNames: (await setShowNames(p.id, value, store)).showNames };
  }, perms);

  return { 'settings.getShowNames': get, 'settings.setShowNames': set };
}
