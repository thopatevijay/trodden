import { getAppContext } from '@forge/api';

/**
 * The app's own identity at run time (M2-11): the rovo:mcp server URL an MCP client connects to,
 * `https://mcp.atlassian.com/forge/<appId>` (ADR-0009, M0-05). The app ID is public (it is in
 * manifest.yml); nothing secret is read here.
 */
export const MCP_SERVER_BASE = 'https://mcp.atlassian.com/forge/';

/** The server URL from an app ARI (`ari:cloud:ecosystem::app/<uuid>`), or null for another shape. */
export function mcpUrlFromAri(appAri: string): string | null {
  const m = /(?:^|[/:])app\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})(?:$|[/?])/i.exec(appAri);
  return m === null ? null : `${MCP_SERVER_BASE}${(m[1] as string).toLowerCase()}`;
}

/** This app's MCP server URL, or null outside a Forge invocation. */
export function mcpServerUrl(): string | null {
  try {
    return mcpUrlFromAri(getAppContext().appAri.toString());
  } catch {
    return null;
  }
}
