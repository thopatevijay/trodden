import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import type { ProjectId } from '../../domain/ids';

vi.mock('@forge/api', () => ({ default: { asUser: () => ({ requestJira: () => Promise.reject(new Error('no live calls in tests')) }) }, route: () => '' }));
const { canBrowse, isProjectAdmin, isSiteAdmin, MAX_PROJECTS_PER_CALL } = await import('./index');

type Body = Parameters<NonNullable<Parameters<typeof canBrowse>[1]>['transport'] & object>[0];
const P = (...ids: string[]) => ids as ProjectId[];

/** A transport that counts calls and answers with the given status and JSON. */
function transport(status: number, json: () => unknown) {
  const calls: Body[] = [];
  const fn = vi.fn((body: Body) => {
    calls.push(body);
    return Promise.resolve({ status, json: () => Promise.resolve(json()) });
  });
  return { fn, calls };
}
const quiet = { log: () => undefined };

describe('canBrowse', () => {
  it('checks 3 projects with exactly one bulk call, as BROWSE_PROJECTS', async () => {
    const t = transport(200, () => ({ projectPermissions: [{ permission: 'BROWSE_PROJECTS', projects: [10000, 10002] }] }));
    const allowed = await canBrowse(P('10000', '10001', '10002'), { transport: t.fn });
    expect(t.fn).toHaveBeenCalledTimes(1);
    expect(t.calls[0]).toEqual({ projectPermissions: [{ permissions: ['BROWSE_PROJECTS'], projects: [10000, 10001, 10002] }] });
    expect([...allowed].sort()).toEqual(['10000', '10002']);
  });

  it('never grants a project it did not ask about', async () => {
    const t = transport(200, () => ({ projectPermissions: [{ permission: 'BROWSE_PROJECTS', projects: [10000, 99999] }] }));
    expect([...(await canBrowse(P('10000'), { transport: t.fn }))]).toEqual(['10000']);
  });

  it('chunks only past the per-call limit', async () => {
    const ids = Array.from({ length: MAX_PROJECTS_PER_CALL + 1 }, (_, i) => String(10_000 + i)) as ProjectId[];
    const t = transport(200, () => ({ projectPermissions: [] }));
    await canBrowse(ids, { transport: t.fn });
    expect(t.fn).toHaveBeenCalledTimes(2);
  });

  it.each([
    ['an HTTP error', () => transport(500, () => ({})).fn, 'HTTP_500'],
    ['a 401', () => transport(401, () => ({})).fn, 'HTTP_401'],
    ['a network error', () => vi.fn(() => Promise.reject(new Error('socket hang up'))), 'NETWORK'],
    ['an unexpected shape', () => transport(200, () => ({ projectPermissions: ['nope'] })).fn, 'PARSE'],
    ['a timeout', () => vi.fn(() => new Promise<never>(() => undefined)), 'TIMEOUT'],
  ])('fails closed on %s, logging the code and never the body', async (_, make, code) => {
    const log = vi.fn();
    const allowed = await canBrowse(P('10000'), { transport: make(), timeoutMs: 20, log });
    expect(allowed.size).toBe(0);
    expect(JSON.parse(String(log.mock.calls[0]?.[0]))).toMatchObject({ level: 'warn', event: 'permission_check_failed', check: 'browse', code });
    expect(String(log.mock.calls[0]?.[0])).not.toContain('socket hang up');
  });
});

describe('admin checks', () => {
  it('isProjectAdmin asks ADMINISTER_PROJECTS through the same call', async () => {
    const t = transport(200, () => ({ projectPermissions: [{ permission: 'ADMINISTER_PROJECTS', projects: [10000] }] }));
    expect(await isProjectAdmin('10000' as ProjectId, { transport: t.fn })).toBe(true);
    expect(t.calls[0]).toEqual({ projectPermissions: [{ permissions: ['ADMINISTER_PROJECTS'], projects: [10000] }] });
    expect(await isProjectAdmin('10001' as ProjectId, { transport: t.fn })).toBe(false);
  });

  it('isSiteAdmin asks global ADMINISTER through the same call', async () => {
    const t = transport(200, () => ({ globalPermissions: ['ADMINISTER'] }));
    expect(await isSiteAdmin({ transport: t.fn })).toBe(true);
    expect(t.calls[0]).toEqual({ globalPermissions: ['ADMINISTER'] });
    expect(await isSiteAdmin({ transport: transport(200, () => ({ globalPermissions: [] })).fn })).toBe(false);
    expect(await isSiteAdmin({ transport: transport(403, () => ({})).fn, ...quiet })).toBe(false);
  });
});

/**
 * Replays M0-03's recorded `POST /rest/api/3/permissions/check` responses, made as the user on the dev
 * site (`fixtures/jira/`, see its README): granted, denied, and 1,001 projects (400). Never hand-written.
 */
interface Recorded {
  readonly request: { readonly path?: string; readonly body: { readonly projectPermissions?: readonly { readonly permissions: readonly string[]; readonly projects: readonly number[] }[] } };
  readonly response?: { readonly status: number; readonly body: unknown };
  readonly status?: number;
  readonly body?: unknown;
}

describe('recorded permissions/check fixtures (M0-03)', () => {
  const dir = 'fixtures/jira';
  const load = (f: string) => JSON.parse(readFileSync(join(dir, f), 'utf8')) as Recorded;
  const files = existsSync(dir)
    ? readdirSync(dir).filter((f) => f.endsWith('.json') && load(f).request.path === '/rest/api/3/permissions/check')
    : [];
  const answer = (fx: Recorded) => fx.response ?? { status: fx.status ?? 0, body: fx.body };
  const asked = (fx: Recorded, permission: string) =>
    (fx.request.body.projectPermissions ?? []).filter((p) => p.permissions.includes(permission)).flatMap((p) => p.projects.map(String)) as ProjectId[];
  const granted = (fx: Recorded, permission: string): Set<string> => {
    const body = answer(fx).body as { projectPermissions?: { permission: string; projects?: number[] }[] };
    return new Set((body.projectPermissions ?? []).filter((p) => p.permission === permission).flatMap((p) => (p.projects ?? []).map(String)));
  };

  it('exist: granted, denied and the over-limit answer', () => {
    expect(files).toEqual(expect.arrayContaining(['permissions-check-granted.json', 'permissions-check-denied.json', 'P5-permissions-check-over-1000.json']));
  });

  it('granted: canBrowse maps the recorded answer with one call (10016 and 10214 yes, 10215 no)', async () => {
    const fx = load('permissions-check-granted.json');
    const t = transport(answer(fx).status, () => answer(fx).body);
    const allowed = await canBrowse(asked(fx, 'BROWSE_PROJECTS'), { transport: t.fn });
    expect(t.fn).toHaveBeenCalledTimes(1);
    expect([...allowed].sort()).toEqual(['10016', '10214']);
    expect(await isProjectAdmin('10214' as ProjectId, { transport: transport(answer(fx).status, () => answer(fx).body).fn })).toBe(false);
  });

  it('denied: no project is browsable and no project is administered', async () => {
    const fx = load('permissions-check-denied.json');
    expect((await canBrowse(asked(fx, 'BROWSE_PROJECTS'), { transport: transport(answer(fx).status, () => answer(fx).body).fn })).size).toBe(0);
    expect(await isProjectAdmin('10215' as ProjectId, { transport: transport(answer(fx).status, () => answer(fx).body).fn })).toBe(false);
  });

  it('over 1,000 projects: the recorded 400 fails closed, and canBrowse never sends more than 1,000', async () => {
    const fx = load('P5-permissions-check-over-1000.json');
    expect(answer(fx).status).toBe(400);
    expect(asked(fx, 'BROWSE_PROJECTS')).toHaveLength(MAX_PROJECTS_PER_CALL + 1);
    const log = vi.fn();
    expect((await canBrowse(['10000' as ProjectId], { transport: transport(400, () => answer(fx).body).fn, log })).size).toBe(0);
    expect(JSON.parse(String(log.mock.calls[0]?.[0]))).toMatchObject({ code: 'HTTP_400' });
  });

  for (const file of files) {
    it(`${file}: canBrowse grants exactly the recorded BROWSE_PROJECTS among the projects asked`, async () => {
      const fx = load(file);
      const ids = asked(fx, 'BROWSE_PROJECTS');
      const ok = answer(fx).status === 200 ? granted(fx, 'BROWSE_PROJECTS') : new Set<string>();
      const allowed = await canBrowse(ids.slice(0, MAX_PROJECTS_PER_CALL), { transport: transport(answer(fx).status, () => answer(fx).body).fn, ...quiet });
      expect([...allowed].sort()).toEqual(ids.slice(0, MAX_PROJECTS_PER_CALL).filter((p) => ok.has(p)).sort());
    });
  }
});

describe('visibility comes only from permissions/check (BL-01 7653764699)', () => {
  it('GET /project/{key} answers 200 to a site admin without Browse, so no guard or adapter calls it', () => {
    const p7 = JSON.parse(readFileSync('fixtures/jira/P7-project-without-browse-as-site-admin.json', 'utf8')) as { status?: number; response?: { status: number } };
    expect(p7.response?.status ?? p7.status).toBe(200);
    for (const file of ['src/adapters/permissions/index.ts', 'src/handlers/guard.ts']) {
      const src = readFileSync(file, 'utf8');
      expect(src, file).not.toMatch(/\/rest\/api\/[23]\/project\b/);
      expect(src, file).not.toMatch(/mypermissions/);
    }
    expect(readFileSync('src/adapters/permissions/index.ts', 'utf8')).toContain('/rest/api/3/permissions/check');
  });
});
