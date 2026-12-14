import { describe, expect, it, vi } from 'vitest';

vi.mock('@forge/api', () => ({ getAppContext: () => ({ appAri: { toString: () => 'ari:cloud:ecosystem::app/8811E08E-B4C6-47B8-8923-166D97E1D09A' } }) }));
const { mcpServerUrl, mcpUrlFromAri } = await import('./app');

describe('mcpServerUrl (M2-11)', () => {
  it('is https://mcp.atlassian.com/forge/<appId> from the app ARI (the app ID is public: manifest.yml)', () => {
    expect(mcpServerUrl()).toBe('https://mcp.atlassian.com/forge/8811e08e-b4c6-47b8-8923-166d97e1d09a');
  });
  it('is null for any other shape', () => {
    expect(mcpUrlFromAri('ari:cloud:ecosystem::extension/not-a-uuid')).toBeNull();
    expect(mcpUrlFromAri('')).toBeNull();
  });
});
