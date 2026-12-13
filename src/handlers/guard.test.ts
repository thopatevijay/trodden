import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { canBrowse, isProjectAdmin, isSiteAdmin } from '../adapters/permissions';
import type { ProjectId } from '../domain/ids';
import { GUARD, NOT_FOUND, guarded, notFound, requireBrowse, requireDiscoveryStarter, requireProjectAdmin, requireSiteAdmin, type Permissions } from './guard';

vi.mock('@forge/api', () => ({ default: { asUser: () => ({ requestJira: () => Promise.reject(new Error('no live calls')) }) }, route: () => '' }));

const perms = (browse: string[], admin: string[] = [], site = false): Permissions => ({
  canBrowse: vi.fn((ids: readonly ProjectId[]) => Promise.resolve(new Set(ids.filter((i) => browse.includes(i))))),
  isProjectAdmin: vi.fn((id: ProjectId) => Promise.resolve(admin.includes(id))),
  isSiteAdmin: vi.fn(() => Promise.resolve(site)),
});
const req = (projectId: string, accountId = '557058:abc') => ({ context: { accountId, extension: { project: { id: projectId } } } });

describe('guards', () => {
  it('requireBrowse / requireProjectAdmin / requireSiteAdmin follow the permissions, failing closed without an account', async () => {
    const p = perms(['10000'], ['10000'], true);
    const ctx = { accountId: '557058:abc' as never, projectId: '10000' as ProjectId };
    expect(await requireBrowse(ctx, p)).toBe(true);
    expect(await requireProjectAdmin(ctx, p)).toBe(true);
    expect(await requireSiteAdmin(ctx, p)).toBe(true);
    expect(await requireBrowse({ ...ctx, projectId: '10001' as ProjectId }, p)).toBe(false);
    expect(await requireProjectAdmin({ ...ctx, projectId: '10001' as ProjectId }, p)).toBe(false);
    expect(await requireBrowse({ accountId: null, projectId: '10000' as ProjectId }, p)).toBe(false);
    expect(await requireSiteAdmin({ accountId: null }, p)).toBe(false);
    expect(await requireBrowse({ accountId: '557058:abc' as never }, p)).toBe(false);
  });

  it('the forbidden and the missing responses are deep-equal and carry no account ID', async () => {
    // A resolver that finds no object answers notFound(); the same resolver for a forbidden project
    // is stopped by the guard. Both must be byte-identical.
    const getProcedure = guarded('browse', () => notFound(), () => perms(['10000']));
    const missing = await getProcedure(req('10000'));
    const forbidden = await getProcedure(req('10001'));
    expect(forbidden).toEqual(missing);
    expect(JSON.stringify(forbidden)).toBe(JSON.stringify(missing));
    expect(JSON.stringify(forbidden)).toBe('{"ok":false,"error":"not_found"}');
    expect(JSON.stringify(forbidden)).not.toContain('557058');
    expect(Object.isFrozen(NOT_FOUND)).toBe(true);
  });

  it('runs the handler with trusted context IDs only when the policy holds', async () => {
    const handler = vi.fn((_req: unknown, ctx: { projectId?: string }) => ({ ok: true, project: ctx.projectId }));
    const fn = guarded('project_admin', handler, () => perms(['10000', '10001'], ['10000']));
    expect(await fn({ ...req('10000'), payload: { projectId: '10001' } })).toEqual({ ok: true, project: '10000' });
    expect(await fn(req('10001'))).toBe(NOT_FOUND);
    expect(handler).toHaveBeenCalledTimes(1);
    expect(fn[GUARD]).toBe('project_admin');
  });

  it('a permission failure (no access) also answers NOT_FOUND', async () => {
    const failing: Permissions = { canBrowse: () => Promise.resolve(new Set()), isProjectAdmin: () => Promise.resolve(false), isSiteAdmin: () => Promise.resolve(false) };
    expect(await guarded('site_admin', () => ({ ok: true }), () => failing)(req('10000'))).toBe(NOT_FOUND);
  });
});

describe('discovery_starter (ADR-0011 amendment: project admin or Jira admin)', () => {
  const ctx = { accountId: '557058:abc' as never, projectId: '10214' as ProjectId };
  const recorded = JSON.parse(readFileSync('fixtures/jira/permissions-check-granted.json', 'utf8')) as { response: { status: number; body: unknown } };
  /** The real adapter answering every check from M0-03's recorded response (BROWSE 10214 yes; ADMINISTER_PROJECTS []; global []). */
  const recordedPerms = (): Permissions => {
    const transport = () => Promise.resolve({ status: recorded.response.status, json: () => Promise.resolve(recorded.response.body) });
    return { canBrowse: (ids) => canBrowse(ids, { transport }), isProjectAdmin: (id) => isProjectAdmin(id, { transport }), isSiteAdmin: () => isSiteAdmin({ transport }) };
  };

  it('denies the recorded user: can browse, but neither project admin nor Jira admin', async () => {
    expect(await requireDiscoveryStarter(ctx, recordedPerms())).toBe(false);
    expect(await guarded('discovery_starter', () => ({ ok: true }), recordedPerms)(req('10214'))).toBe(NOT_FOUND);
  });

  it('allows a project admin', async () => {
    expect(await requireDiscoveryStarter(ctx, perms(['10214'], ['10214'], false))).toBe(true);
  });

  it('allows a Jira admin who is not a project admin', async () => {
    expect(await requireDiscoveryStarter(ctx, perms(['10214'], [], true))).toBe(true);
  });

  it('still needs BROWSE: a Jira admin without Browse on the project is denied', async () => {
    expect(await requireDiscoveryStarter(ctx, perms([], ['10214'], true))).toBe(false);
  });

  it('project_admin keeps its meaning: a Jira admin alone is not a project admin', async () => {
    expect(await requireProjectAdmin(ctx, perms(['10214'], [], true))).toBe(false);
  });
});
