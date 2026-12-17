import { describe, expect, it, vi } from 'vitest';

vi.mock('@forge/api', () => ({ getAppContext: () => ({ appAri: { toString: () => 'ari:cloud:ecosystem::app/8811E08E-B4C6-47B8-8923-166D97E1D09A' } }) }));
const { appConsoleUrl, consoleUrlFromAri, mcpServerUrl, mcpUrlFromAri } = await import('./app');

describe('mcpServerUrl (M2-11)', () => {
  it('is https://mcp.atlassian.com/forge/<appId> from the app ARI (the app ID is public: manifest.yml)', () => {
    expect(mcpServerUrl()).toBe('https://mcp.atlassian.com/forge/8811e08e-b4c6-47b8-8923-166d97e1d09a');
  });
  it('is null for any other shape', () => {
    expect(mcpUrlFromAri('ari:cloud:ecosystem::extension/not-a-uuid')).toBeNull();
    expect(mcpUrlFromAri('')).toBeNull();
  });
});

describe('appConsoleUrl (BL-01 7791331399)', () => {
  it('is the running app\'s developer console, so the listing copy links to its own app', () => {
    expect(appConsoleUrl()).toBe('https://developer.atlassian.com/console/myapps/8811e08e-b4c6-47b8-8923-166d97e1d09a/');
    expect(consoleUrlFromAri('ari:cloud:ecosystem::app/2d82cb7d-a361-4c08-bf23-571db0dbdd9b')).toBe('https://developer.atlassian.com/console/myapps/2d82cb7d-a361-4c08-bf23-571db0dbdd9b/');
  });
  it('is null for any other shape', () => {
    expect(consoleUrlFromAri('ari:cloud:ecosystem::extension/not-a-uuid')).toBeNull();
  });
});
