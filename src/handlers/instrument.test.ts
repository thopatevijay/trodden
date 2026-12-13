import { describe, expect, it } from 'vitest';
import { GUARD, guarded, type Permissions } from './guard';
import { instrumented } from './instrument';

const admin: Permissions = { canBrowse: () => Promise.resolve(new Set()), isProjectAdmin: () => Promise.resolve(false), isSiteAdmin: () => Promise.resolve(true) };
const req = { context: { accountId: '557058:a' }, payload: { summary: 'secret text', email: 'a@b.c' } };
const parse = (lines: string[]) => lines.map((l) => JSON.parse(l) as Record<string, unknown>);

describe('instrumented resolvers (M1-04)', () => {
  it('logs start and done with ms and the runId, keeps the guard, and never logs the payload', async () => {
    const lines: string[] = [];
    let t = 0;
    const fn = instrumented('startDiscovery', guarded('site_admin', () => ({ state: 'started', runId: 'run-9' }), () => admin), (l) => lines.push(l), () => (t += 7));
    expect(fn[GUARD]).toBe('site_admin');
    expect(await fn(req)).toEqual({ state: 'started', runId: 'run-9' });
    expect(parse(lines)).toMatchObject([
      { event: 'resolver_start', step: 'startDiscovery' },
      { event: 'resolver_done', step: 'startDiscovery', ms: 7, outcome: 'ok', runId: 'run-9' },
    ]);
    expect(lines.join()).not.toMatch(/secret text|a@b\.c|557058/);
  });

  it('logs the payload runId on start and done when it is a UUID (BL-01: discovery.status polls)', async () => {
    const lines: string[] = [];
    const runId = '0b6f1a52-3c1e-4d7a-9f53-2a0c8e4b9d10';
    const fn = instrumented('discovery.status', guarded('site_admin', () => ({ state: 'running', step: 'collect' }), () => admin), (l) => lines.push(l));
    await fn({ ...req, payload: { runId } });
    expect(parse(lines)).toMatchObject([
      { event: 'resolver_start', step: 'discovery.status', runId },
      { event: 'resolver_done', step: 'discovery.status', outcome: 'ok', runId },
    ]);
  });

  it('never logs a payload runId that is not a UUID', async () => {
    const lines: string[] = [];
    const fn = instrumented('discovery.status', guarded('site_admin', () => ({ state: 'running' }), () => admin), (l) => lines.push(l));
    await fn({ ...req, payload: { runId: 'Refund_for_Jane' } });
    expect(parse(lines).every((l) => !('runId' in l))).toBe(true);
    expect(lines.join()).not.toContain('Jane');
  });

  it('logs not_found as the outcome of a refused call', async () => {
    const lines: string[] = [];
    const fn = instrumented('adminHealth', guarded('site_admin', () => ({ ok: true }), () => ({ ...admin, isSiteAdmin: () => Promise.resolve(false) })), (l) => lines.push(l));
    await fn(req);
    expect(parse(lines)[1]).toMatchObject({ event: 'resolver_done', outcome: 'not_found' });
  });

  it('logs a failure with a code at error level and rethrows', async () => {
    const lines: string[] = [];
    const fn = instrumented('getRun', guarded('site_admin', () => Promise.reject(new TypeError('Refund for Jane')), () => admin), (l) => lines.push(l));
    await expect(fn(req)).rejects.toThrow('Refund for Jane');
    expect(parse(lines)[1]).toMatchObject({ level: 'error', event: 'resolver_failed', step: 'getRun', code: 'TypeError' });
    expect(lines.join()).not.toContain('Jane');
  });
});
