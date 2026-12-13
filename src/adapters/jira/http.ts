import api, { assumeTrustedRoute } from '@forge/api';

/**
 * The one way Trodden calls Jira: a per-call timeout and one error type (`JiraError`), never the
 * response body in errors or logs. Paths are built by the adapters from validated IDs and
 * URI-encoded query values only.
 */
export type JiraErrorCode = 'rate_limited' | 'jira_error' | 'timeout' | 'not_found' | 'forbidden' | 'bad_response';

export class JiraError extends Error {
  constructor(
    readonly code: JiraErrorCode,
    readonly status: number | null,
    readonly path: string,
  ) {
    super(`Jira ${code}${status === null ? '' : ` (${status})`}: ${path.split('?')[0] ?? path}`);
    this.name = 'JiraError';
  }
}

export interface JiraRequest {
  readonly method: 'GET' | 'POST';
  readonly path: string;
  readonly body?: unknown;
}

/** A Jira response as Trodden reads it: status, headers (rate limits) and the JSON body. */
export interface JiraResponse {
  readonly status: number;
  readonly headers?: { get(name: string): string | null };
  json(): Promise<unknown>;
}

/** One HTTP call. Tests replace it with a replay of `fixtures/jira/`. */
export type JiraTransport = (req: JiraRequest) => Promise<JiraResponse>;

/** Jira answered 429: retry no sooner than `retryAfterSec` (ADR-0005). Thrown by the client (client.ts). */
export class RateLimited extends Error {
  constructor(
    readonly retryAfterSec: number,
    readonly path: string,
  ) {
    super(`Jira rate limited: retry after ${retryAfterSec}s (${path.split('?')[0] ?? path})`);
    this.name = 'RateLimited';
  }
}

export const DEFAULT_JIRA_TIMEOUT_MS = 10_000;

/** The real transport, as the app (queue consumers: there is no user) or as the calling user. */
export function forgeTransport(as: 'app' | 'user'): JiraTransport {
  return (req) => {
    const client = as === 'app' ? api.asApp() : api.asUser();
    return client.requestJira(assumeTrustedRoute(req.path), {
      method: req.method,
      headers: { Accept: 'application/json', ...(req.body === undefined ? {} : { 'Content-Type': 'application/json' }) },
      ...(req.body === undefined ? {} : { body: JSON.stringify(req.body) }),
    });
  };
}

function codeFor(status: number): JiraErrorCode {
  if (status === 429) return 'rate_limited';
  if (status === 404) return 'not_found';
  if (status === 401 || status === 403) return 'forbidden';
  return 'jira_error';
}

/** Calls Jira and returns the parsed JSON, or throws `JiraError`. */
export async function jiraJson(transport: JiraTransport, req: JiraRequest, timeoutMs = DEFAULT_JIRA_TIMEOUT_MS): Promise<unknown> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new JiraError('timeout', null, req.path)), timeoutMs);
  });
  try {
    const call = transport(req).catch((err: unknown) =>
      Promise.reject(err instanceof RateLimited || err instanceof JiraError ? err : new JiraError('jira_error', null, req.path)),
    );
    const res = await Promise.race([call, timeout]);
    if (res.status < 200 || res.status >= 300) throw new JiraError(codeFor(res.status), res.status, req.path);
    return await Promise.race([res.json().catch(() => Promise.reject(new JiraError('bad_response', res.status, req.path))), timeout]);
  } finally {
    clearTimeout(timer);
  }
}

/** Narrowing helpers for untrusted JSON. */
export const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
export const asArray = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
export const asString = (v: unknown): string | null => (typeof v === 'string' ? v : typeof v === 'number' ? String(v) : null);
