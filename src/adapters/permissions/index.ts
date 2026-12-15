import api, { route } from '@forge/api';
import type { ProjectId } from '../../domain/ids';
import { consoleSink, logLine } from '../log';

/**
 * Jira permissions, always **as the calling user** (ADR-0011), through one bulk
 * `POST /rest/api/3/permissions/check`. Every answer fails closed: on any error, timeout or
 * unexpected shape the answer is "no", logged with a code and never the response body.
 */

export const PERMISSIONS_CHECK_PATH = '/rest/api/3/permissions/check';
export const DEFAULT_PERMISSION_TIMEOUT_MS = 5_000;
/**
 * Projects per bulk call: Jira answers 400 "Cannot check more than 1000 projects at a time" to 1,001
 * (`fixtures/jira/P5-permissions-check-over-1000.json`, recorded by M0-03).
 */
export const MAX_PROJECTS_PER_CALL = 1_000;

export interface PermissionCheckBody {
  readonly globalPermissions?: readonly string[];
  readonly projectPermissions?: readonly { readonly permissions: readonly string[]; readonly projects: readonly number[] }[];
}

/** The transport: one POST as the user. Tests pass a fake that counts calls. */
export type PermissionTransport = (body: PermissionCheckBody) => Promise<{ readonly status: number; json(): Promise<unknown> }>;

export interface PermissionOptions {
  readonly transport?: PermissionTransport;
  readonly timeoutMs?: number;
  readonly log?: (line: string) => void;
}

/** The real transport, as the calling user; exported so the agent read can meter it (M3-11). */
export const asUserPermissionTransport: PermissionTransport = (body) =>
  api.asUser().requestJira(route`/rest/api/3/permissions/check`, {
    method: 'POST',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });

interface Granted {
  readonly global: ReadonlySet<string>;
  /** permission key → project IDs (as strings) granted. */
  readonly projects: ReadonlyMap<string, ReadonlySet<string>>;
}

class CheckFailed extends Error {
  constructor(readonly code: string) {
    super(code);
  }
}

function parse(json: unknown): Granted {
  if (typeof json !== 'object' || json === null) throw new CheckFailed('PARSE');
  const o = json as { globalPermissions?: unknown; projectPermissions?: unknown };
  const global = new Set(Array.isArray(o.globalPermissions) ? o.globalPermissions.filter((p): p is string => typeof p === 'string') : []);
  const projects = new Map<string, Set<string>>();
  for (const entry of Array.isArray(o.projectPermissions) ? (o.projectPermissions as unknown[]) : []) {
    if (typeof entry !== 'object' || entry === null) throw new CheckFailed('PARSE');
    const e = entry as { permission?: unknown; projects?: unknown };
    if (typeof e.permission !== 'string') throw new CheckFailed('PARSE');
    const ids = Array.isArray(e.projects) ? e.projects.map(String) : [];
    projects.set(e.permission, new Set([...(projects.get(e.permission) ?? []), ...ids]));
  }
  return { global, projects };
}

/** One call; throws `CheckFailed` with a code on any failure. */
async function check(body: PermissionCheckBody, options: PermissionOptions): Promise<Granted> {
  const transport = options.transport ?? asUserPermissionTransport;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new CheckFailed('TIMEOUT')), options.timeoutMs ?? DEFAULT_PERMISSION_TIMEOUT_MS);
  });
  try {
    const res = await Promise.race([transport(body).catch(() => Promise.reject(new CheckFailed('NETWORK'))), timeout]);
    if (res.status < 200 || res.status >= 300) throw new CheckFailed(`HTTP_${res.status}`);
    return parse(await Promise.race([res.json().catch(() => Promise.reject(new CheckFailed('PARSE'))), timeout]));
  } finally {
    clearTimeout(timer);
  }
}

/** Runs a check, failing closed: `null` (= no access) on any error, logged by code only. */
async function checkOrDeny(body: PermissionCheckBody, what: string, options: PermissionOptions): Promise<Granted | null> {
  try {
    return await check(body, options);
  } catch (err: unknown) {
    const code = err instanceof CheckFailed ? err.code : 'UNKNOWN';
    (options.log ?? consoleSink)(logLine('warn', 'permission_check_failed', { check: what, code }));
    return null;
  }
}

const numeric = (ids: readonly ProjectId[]): number[] => ids.map(Number);

/** The projects the user may browse, from one bulk call (chunked only past `MAX_PROJECTS_PER_CALL`). */
export async function canBrowse(projectIds: readonly ProjectId[], options: PermissionOptions = {}): Promise<Set<ProjectId>> {
  const unique = [...new Set(projectIds)];
  const allowed = new Set<ProjectId>();
  for (let i = 0; i < unique.length; i += MAX_PROJECTS_PER_CALL) {
    const chunk = unique.slice(i, i + MAX_PROJECTS_PER_CALL);
    const granted = await checkOrDeny({ projectPermissions: [{ permissions: ['BROWSE_PROJECTS'], projects: numeric(chunk) }] }, 'browse', options);
    const ids = granted?.projects.get('BROWSE_PROJECTS') ?? new Set<string>();
    for (const p of chunk) if (ids.has(p)) allowed.add(p);
  }
  return allowed;
}

/** Whether the user administers the project (`ADMINISTER_PROJECTS`). */
export async function isProjectAdmin(projectId: ProjectId, options: PermissionOptions = {}): Promise<boolean> {
  const granted = await checkOrDeny({ projectPermissions: [{ permissions: ['ADMINISTER_PROJECTS'], projects: numeric([projectId]) }] }, 'project_admin', options);
  return granted?.projects.get('ADMINISTER_PROJECTS')?.has(projectId) ?? false;
}

/** Whether the user is a Jira administrator (global `ADMINISTER`). */
export async function isSiteAdmin(options: PermissionOptions = {}): Promise<boolean> {
  const granted = await checkOrDeny({ globalPermissions: ['ADMINISTER'] }, 'site_admin', options);
  return granted?.global.has('ADMINISTER') ?? false;
}
