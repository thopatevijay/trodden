import { forgeTransport, type JiraTransport } from '../../adapters/jira/http';
import { teamFieldOptions, type TeamFieldOption } from '../../adapters/jira/team-fields';
import { forgeKvs, getProjectTeamField, setProjectTeamField, type KeyValueStore } from '../../adapters/kvs/store';
import type { ClientOptions } from '../../adapters/sql/client';
import { ownsProcedureInProject } from '../../adapters/sql/procedure';
import { sampleTeamField } from '../../adapters/sql/sample';
import { parseFieldId, type FieldId, type ProjectId } from '../../domain/ids';
import type { ContextIds, ResolverRequest } from '../context';
import { guarded, notFound, userPermissions, type GuardedResolver, type NotFound, type Permissions } from '../guard';
import { field } from './projectPage';

/**
 * The project's team field (ADR-0033). Every resolver is guarded by BROWSE on the context project, as the
 * user; the project comes only from `req.context`. Listing and changing need a project admin or the owner
 * of a procedure in this project, else "not found".
 *
 * - `teamField.get`               → the field ID in effect, where it comes from, the sample default, and whether the
 *                                   viewer may change it.
 *                                   No field list: it costs no Jira call beyond the permission check.
 * - `teamField.options`           → the site's single-select and radio fields, named as the user (owner path only).
 * - `teamField.set { fieldId }`   → stores a field ID of an allowed type, or `null` to clear; the next discovery run
 *                                   uses it, stored runs and versions are never rewritten.
 */
export interface TeamFieldDeps {
  readonly perms?: () => Permissions;
  readonly store?: KeyValueStore;
  readonly client?: ClientOptions;
  /** Jira as the viewer: the field list. */
  readonly userJira?: () => JiraTransport;
  /** The sample's Team field for a project (ADR-0031), else null. */
  readonly sampleField?: (projectId: ProjectId, client: ClientOptions) => Promise<FieldId | null>;
}

export type TeamFieldSource = 'setting' | 'sample' | 'none';
export type TeamFieldView = {
  readonly ok: true;
  /** The field the next discovery run reads; null → no team ("Team not recorded"). */
  readonly fieldId: FieldId | null;
  readonly source: TeamFieldSource;
  /** What clearing the setting falls back to: the sample's Team field on the sample project, else null. */
  readonly defaultFieldId: FieldId | null;
  readonly canChange: boolean;
};
export type TeamFieldOptionsView = { readonly ok: true; readonly fields: readonly TeamFieldOption[] };
export type TeamFieldBad = { readonly ok: false; readonly error: 'bad_request'; readonly reason: 'bad_setting' | 'bad_field_type' };

const bad = (reason: TeamFieldBad['reason']): TeamFieldBad => ({ ok: false, error: 'bad_request', reason });

type Keys = 'teamField.get' | 'teamField.options' | 'teamField.set';

export function teamFieldResolvers(deps: TeamFieldDeps = {}): Record<Keys, GuardedResolver<unknown>> {
  const { perms = userPermissions, store = forgeKvs, client = {}, userJira = () => forgeTransport('user'), sampleField = (p, c) => sampleTeamField(p, c) } = deps;

  /** A project admin, or the owner of a non-retired procedure in this project (the SQL check runs first: no Jira call). */
  const canChange = async (ctx: ContextIds, projectId: ProjectId): Promise<boolean> =>
    ctx.accountId !== null && ((await ownsProcedureInProject(projectId, ctx.accountId, client)) || (await perms().isProjectAdmin(projectId)));

  const view = async (projectId: ProjectId, change: boolean): Promise<TeamFieldView> => {
    const [setting, sample] = await Promise.all([getProjectTeamField(projectId, store), sampleField(projectId, client)]);
    const base = { ok: true as const, defaultFieldId: sample, canChange: change };
    if (setting !== null) return { ...base, fieldId: setting, source: 'setting' };
    return { ...base, fieldId: sample, source: sample === null ? 'none' : 'sample' };
  };

  const get = guarded('browse', async (_req: ResolverRequest, ctx: ContextIds): Promise<TeamFieldView | NotFound> => {
    if (ctx.projectId === undefined) return notFound();
    return view(ctx.projectId, await canChange(ctx, ctx.projectId));
  }, perms);

  const options = guarded('browse', async (_req: ResolverRequest, ctx: ContextIds): Promise<TeamFieldOptionsView | NotFound> => {
    if (ctx.projectId === undefined || !(await canChange(ctx, ctx.projectId))) return notFound();
    return { ok: true, fields: await teamFieldOptions(userJira()) };
  }, perms);

  const set = guarded('browse', async (req: ResolverRequest, ctx: ContextIds): Promise<TeamFieldView | TeamFieldBad | NotFound> => {
    if (ctx.projectId === undefined || !(await canChange(ctx, ctx.projectId))) return notFound();
    const value = field(req.payload, 'fieldId');
    if (value === null) {
      await setProjectTeamField(ctx.projectId, null, store);
      return view(ctx.projectId, true);
    }
    const fieldId = typeof value === 'string' ? parseFieldId(value) : null;
    if (fieldId === null) return bad('bad_setting');
    // Re-read the allowed fields as the user: a field that is missing, not visible or of another type is refused.
    const allowed = await teamFieldOptions(userJira(), Number.POSITIVE_INFINITY);
    if (!allowed.some((f) => f.id === fieldId)) return bad('bad_field_type');
    await setProjectTeamField(ctx.projectId, fieldId, store);
    return view(ctx.projectId, true);
  }, perms);

  return { 'teamField.get': get, 'teamField.options': options, 'teamField.set': set };
}
