import { getAppContext } from '@forge/api';

/**
 * The app's own identity at run time (M2-11): the rovo:mcp server URL an MCP client connects to,
 * `https://mcp.atlassian.com/forge/<appId>` (ADR-0009, M0-05), and the app's developer console.
 * Both come from the running app's ARI, so the Marketplace listing copy (its own app ID, M4-05)
 * links to itself. The app ID is public (it is in manifest.yml); nothing secret is read here.
 */
export const MCP_SERVER_BASE = 'https://mcp.atlassian.com/forge/';
export const CONSOLE_BASE = 'https://developer.atlassian.com/console/myapps/';

/** The lower-case app UUID from an app ARI (`ari:cloud:ecosystem::app/<uuid>`), or null for another shape. */
export function appIdFromAri(appAri: string): string | null {
  const m = /(?:^|[/:])app\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})(?:$|[/?])/i.exec(appAri);
  return m === null ? null : (m[1] as string).toLowerCase();
}

/** The server URL from an app ARI, or null for another shape. */
export function mcpUrlFromAri(appAri: string): string | null {
  const id = appIdFromAri(appAri);
  return id === null ? null : `${MCP_SERVER_BASE}${id}`;
}

/** The app's developer console (invocation errors are under Metrics) from an app ARI, or null. */
export function consoleUrlFromAri(appAri: string): string | null {
  const id = appIdFromAri(appAri);
  return id === null ? null : `${CONSOLE_BASE}${id}/`;
}

function fromContext(f: (appAri: string) => string | null): string | null {
  try {
    return f(getAppContext().appAri.toString());
  } catch {
    return null;
  }
}

/** This app's MCP server URL, or null outside a Forge invocation. */
export const mcpServerUrl = (): string | null => fromContext(mcpUrlFromAri);

/** This app's developer console URL, or null outside a Forge invocation. */
export const appConsoleUrl = (): string | null => fromContext(consoleUrlFromAri);
