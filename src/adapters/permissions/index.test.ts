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
    expect(JSON.parse(String(log.mock.calls[0]?.[0]))).toEqual({ event: 'permission_check_failed', check: 'browse', code });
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
 * Replays M0-03's recorded `POST /rest/api/3/permissions/check` responses (granted and denied).
 * Expected shape per file: `{ request: { body }, response: { status, body } }`. Never hand-written:
 * until M0-03 records them, this fails (BL-01; blocker comment on M0-03).
 */
describe('recorded permissions/check fixtures (M0-03)', () => {
  const dir = 'fixtures/jira';
  const files = existsSync(dir) ? readdirSync(dir).filter((f) => /permission/i.test(f) && f.endsWith('.json')) : [];

  it('exist, granted and denied', () => {
    expect(files.length, 'M0-03 has not recorded fixtures/jira/*permission*.json yet').toBeGreaterThan(0);
  });

  for (const file of files) {
    it(`${file}: canBrowse maps the recorded answer`, async () => {
      const fx = JSON.parse(readFileSync(join(dir, file), 'utf8')) as { request: { body: { projectPermissions?: { projects: number[] }[] } }; response: { status: number; body: { projectPermissions?: { permission: string; projects?: number[] }[] } } };
      const asked = (fx.request.body.projectPermissions?.[0]?.projects ?? []).map(String) as ProjectId[];
      const granted = new Set((fx.response.body.projectPermissions ?? []).filter((p) => p.permission === 'BROWSE_PROJECTS').flatMap((p) => (p.projects ?? []).map(String)));
      const t = transport(fx.response.status, () => fx.response.body);
      const allowed = await canBrowse(asked, { transport: t.fn, ...quiet });
      expect(t.fn).toHaveBeenCalledTimes(1);
      expect([...allowed].sort()).toEqual(asked.filter((p) => fx.response.status === 200 && granted.has(p)).sort());
    });
  }
});
