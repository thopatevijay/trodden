import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fixture, replay, TRODJR } from '../../adapters/jira/replay';
import { projectWorkTypes } from '../../adapters/jira/issueTypes';
import { llmTokensKey, type KeyValueStore } from '../../adapters/kvs/store';
import { canBrowse } from '../../adapters/permissions';
import type { RecentRun } from '../../adapters/sql/runs';
import { GUARD } from '../guard';
import { adminHealth, FAILURE_WINDOW_MS, type HealthDeps } from './adminHealth';

const CONSOLE_URL = 'https://developer.atlassian.com/console/myapps/8811e08e-b4c6-47b8-8923-166d97e1d09a/';

const stub = vi.hoisted((): { siteAdmin: boolean; deps: unknown } => ({ siteAdmin: false, deps: null }));

vi.mock('@forge/api', () => ({ default: { asUser: () => ({ requestJira: () => Promise.reject(new Error('no live calls')) }) }, route: () => '', assumeTrustedRoute: (p: string) => p }));
vi.mock('@forge/sql', () => ({ sql: {}, migrationRunner: {} }));
vi.mock('@forge/kvs', () => ({ kvs: {} }));
vi.mock('@forge/events', () => ({ Queue: class {} }));
// The stubbed permission adapter: only the admin check changes; everything else is the real module.
vi.mock('../../adapters/permissions', async (orig) => ({ ...(await orig<typeof import('../../adapters/permissions')>()), isSiteAdmin: () => Promise.resolve(stub.siteAdmin) }));
vi.mock('./adminHealth', async (orig) => ({ ...(await orig<typeof import('./adminHealth')>()), forgeHealthDeps: () => stub.deps }));

const NOW = Date.UTC(2026, 11, 12, 15, 0, 0);

const run = (over: Partial<RecentRun>): RecentRun => ({
  runId: 'run-1', projectId: '10214', issueTypeId: '10002', state: 'drafted', createdAt: NOW - 1000, updatedAt: NOW - 500,
  collectMs: 820, mineMs: 3, labelMs: null, casesN: 60, llmCalls: 0, tokensIn: 0, tokensOut: 0, errorCode: null, approvedN: null, ...over,
});

/** Recorded permission check: BROWSE on 10016 and 10214 only (M0-03). */
const granted = fixture('permissions-check-granted.json');

function deps(over: Partial<HealthDeps> = {}, kv: Record<string, unknown> = {}): HealthDeps & { since: number[] } {
  const since: number[] = [];
  const kvs: KeyValueStore = { get: <T>(k: string) => Promise.resolve(kv[k] as T | undefined), set: () => Promise.resolve() };
  return {
    since,
    migrated: () => Promise.resolve({ state: 'ready', applied: [] }),
    consoleUrl: () => CONSOLE_URL,
    recentRuns: () => Promise.resolve([run({ approvedN: 1 }), run({ runId: 'run-2', projectId: '10215', state: 'failed', casesN: null, collectMs: null, mineMs: null, errorCode: 'jira_error' })]),
    failuresSince: (s) => {
      since.push(s);
      return Promise.resolve([{ code: 'jira_error', count: 2 }, { code: 'rate_limited', count: 1 }]);
    },
    pendingPublications: () => Promise.resolve(1),
    kvs,
    canBrowse: (ids) => canBrowse(ids, { transport: () => Promise.resolve({ status: granted.status, json: () => Promise.resolve(granted.body) }) }),
    workTypes: (projectId) => projectWorkTypes(replay(...TRODJR), projectId),
    now: () => NOW,
    log: () => undefined,
    ...over,
  };
}

const adminReq = { context: { accountId: '557058:admin-1' } };

describe('adminHealth resolver (M1-04)', () => {
  beforeEach(() => {
    stub.siteAdmin = false;
    stub.deps = deps();
  });

  it('is guarded site_admin, and a non-admin gets not_found without any read', async () => {
    const { RESOLVERS } = await import('./index');
    const fn = RESOLVERS['adminHealth'];
    expect(fn?.[GUARD]).toBe('site_admin');
    const reads = vi.fn(() => Promise.resolve([]));
    stub.deps = deps({ recentRuns: reads });
    expect(await fn?.(adminReq)).toEqual({ ok: false, error: 'not_found' });
    expect(await fn?.({ context: {} })).toEqual({ ok: false, error: 'not_found' });
    expect(reads).not.toHaveBeenCalled();
  });

  it('returns the four sections for a site admin', async () => {
    stub.siteAdmin = true;
    stub.deps = deps({}, { [llmTokensKey(NOW)]: { tokensIn: 51_400, tokensOut: 205, calls: 1 } });
    const { RESOLVERS } = await import('./index');
    const res = await RESOLVERS['adminHealth']?.(adminReq);
    expect(res).toMatchObject({
      state: 'ready',
      runs: [
        // run-1 had v1 approved from it (BL-01 7700893272: the panel badged it "Draft").
        { runId: 'run-1', workType: { id: '10002', name: 'Task' }, state: 'drafted', collectMs: 820, mineMs: 3, casesN: 60, tokens: 0, approvedN: 1 },
        // 10215: the recorded check grants no BROWSE, so the name is not resolved (IDs show).
        { runId: 'run-2', workType: { id: '10002', name: null }, state: 'failed', errorCode: 'jira_error', approvedN: null },
      ],
      failures: { since: NOW - FAILURE_WINDOW_MS, total: 3, byCode: [{ code: 'jira_error', count: 2 }, { code: 'rate_limited', count: 1 }] },
      spend: { day: '2026-12-12', tokensIn: 51_400, tokensOut: 205, calls: 1 },
      pending: 1,
      consoleUrl: CONSOLE_URL,
    });
    expect((res as { spend: { costUsd: number } }).spend.costUsd).toBeCloseTo(0.0262, 4);
    expect((res as { spend: { cap: number } }).spend.cap).toBe(400_000);
  });
});

describe('adminHealth sections', () => {
  it('reads the 24 h window and the UTC-day KVS key llm:tokens:<YYYY-MM-DD>; spend is null when absent', async () => {
    const d = deps();
    const res = await adminHealth(d);
    expect(d.since).toEqual([NOW - 24 * 60 * 60 * 1000]);
    expect(llmTokensKey(Date.UTC(2026, 11, 12, 23, 59))).toBe('llm:tokens:2026-12-12');
    expect(llmTokensKey(Date.UTC(2026, 11, 13, 0, 0))).toBe('llm:tokens:2026-12-13');
    expect(res).toMatchObject({ state: 'ready', spend: null });
  });

  it('empty site: no runs, no failures, no pending, no Jira calls', async () => {
    const browse = vi.fn(() => Promise.resolve(new Set<never>()));
    const res = await adminHealth(deps({ recentRuns: () => Promise.resolve([]), failuresSince: () => Promise.resolve([]), pendingPublications: () => Promise.resolve(0), canBrowse: browse }));
    expect(res).toMatchObject({ state: 'ready', runs: [], failures: { total: 0, byCode: [] }, pending: 0, spend: null });
    expect(browse).not.toHaveBeenCalled();
  });

  it('setting up and setup error pass through; a names failure shows IDs', async () => {
    expect(await adminHealth(deps({ migrated: () => Promise.resolve({ state: 'pending' }) }))).toEqual({ state: 'setting_up' });
    expect(await adminHealth(deps({ migrated: () => Promise.resolve({ state: 'error', error: 'x' }) }))).toEqual({ state: 'error', reason: 'setup' });
    const lines: string[] = [];
    const res = await adminHealth(deps({ workTypes: () => Promise.reject(new Error('boom')), log: (l) => lines.push(l) }));
    expect(res).toMatchObject({ runs: [{ workType: { name: null } }, { workType: { name: null } }] });
    expect(lines.map((l) => (JSON.parse(l) as { event: string }).event)).toEqual(['work_type_names_failed']);
  });

  it('the console link is the running app\'s (BL-01 7791331399); outside Forge it is the app list', async () => {
    expect(await adminHealth(deps())).toMatchObject({ consoleUrl: CONSOLE_URL });
    expect(await adminHealth(deps({ consoleUrl: () => null }))).toMatchObject({ consoleUrl: 'https://developer.atlassian.com/console/myapps/' });
  });
});
