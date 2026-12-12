import { describe, expect, it, vi } from 'vitest';
import { GUARD } from '../guard';
import { RESOLVERS } from './index';

vi.mock('@forge/api', () => ({ default: { asUser: () => ({ requestJira: () => Promise.reject(new Error('no live calls')) }) }, route: () => '' }));

describe('resolver map', () => {
  it('has resolvers, and every exported resolver is wrapped by a guard', () => {
    expect(Object.keys(RESOLVERS).length).toBeGreaterThan(0);
    for (const [key, fn] of Object.entries(RESOLVERS)) {
      expect(['browse', 'project_admin', 'site_admin', 'discovery_starter'], key).toContain(fn[GUARD]);
    }
  });

  it('an unguarded function would fail this check', () => {
    const plain = (() => ({ ok: true })) as unknown as Record<symbol, unknown>;
    expect(plain[GUARD]).toBeUndefined();
  });
});
