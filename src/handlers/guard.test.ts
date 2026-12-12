import { describe, expect, it, vi } from 'vitest';
import type { ProjectId } from '../domain/ids';
import { GUARD, NOT_FOUND, guarded, notFound, requireBrowse, requireProjectAdmin, requireSiteAdmin, type Permissions } from './guard';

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
