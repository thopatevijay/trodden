import { describe, expect, it, vi } from 'vitest';

vi.mock('@forge/api', () => ({ default: {}, assumeTrustedRoute: (p: string) => p, route: () => '', getAppContext: () => ({ installationAri: 'ari:test' }) }));
vi.mock('@forge/events', () => ({ Queue: class {} }));
vi.mock('@forge/kvs', () => ({ kvs: {} }));
vi.mock('@forge/sql', () => ({ sql: {}, migrationRunner: {} }));
const ensureMigrated = vi.fn(() => Promise.resolve({ state: 'pending' as const }));
vi.mock('../../adapters/sql/migrate', async (orig) => ({ ...(await orig<typeof import('../../adapters/sql/migrate')>()), ensureMigrated }));

const { PAGE_WAIT_MS } = await import('../../adapters/sql/migrate');
const { forgeDeps } = await import('./projectPage');
const { forgeDriftDeps } = await import('./drift');

/**
 * BL-01, M2-GATE: "Setting up…" never showed on a fresh install. The project page waited the default
 * 8 s for the lazy run, past the UI's 2 s "Still loading" timer (POLL_MS/SLOW_MS in ProjectPage.tsx).
 */
describe('page resolvers wait briefly for migrations, then answer pending', () => {
  it('the wait is under the UI slow timer (2 s)', () => {
    expect(PAGE_WAIT_MS).toBeLessThan(2_000);
  });

  it('listWorkTypes and drift.badge pass the short wait and name their source', async () => {
    expect(await forgeDeps().migrated()).toEqual({ state: 'pending' });
    expect(await forgeDriftDeps().migrated?.()).toEqual({ state: 'pending' });
    expect(ensureMigrated.mock.calls).toEqual([[{ source: 'projectPage', waitMs: PAGE_WAIT_MS }], [{ source: 'driftBadge', waitMs: PAGE_WAIT_MS }]]);
  });
});
