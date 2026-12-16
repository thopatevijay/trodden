import { randomUUID } from 'node:crypto';
import { log, type LogFields } from '../log';
import type { JiraRequest, JiraResponse, JiraTransport } from './http';
import { asArray, isRecord } from './http';

/**
 * Per-call points instrumentation (M3-11, ADR-0020). Every outbound Jira call made through a metered
 * transport writes one allow-listed `jira_call` log line: the run (or flow correlation) ID, the flow,
 * the endpoint class, the returned object counts and the points.
 *
 * **Points are derived, not observed.** M0-03 recorded 983 responses and none carried a header
 * reporting points used or remaining (`docs/evidence/jira-points.md`); Jira sends only the burst
 * limiter. So the points are the documented formula, 1 per call + 1 per returned object + 2 per user
 * object, in M0-03's two readings:
 * - `points` (lean): top-level entities only (issues, histories, comments, …; a top-level user counts 2)
 * - `pointsAuthors` (conservative): also every embedded user object (history and comment authors) at 2
 *
 * The line also carries the burst headers M0-03 recorded (`x-ratelimit-remaining`, the burst policy's
 * `q=`), any other policy's counts from `ratelimit-policy` / `ratelimit` (`pointsQuota`,
 * `pointsRemaining`, `pointsWindowSec`) and `pointsHeader: true` if Jira ever sends one of the points-limit headers
 * M0-03 looked for, so a live run shows when the derivation can be replaced by an observation.
 * Only counts, IDs and enum values reach the line: never a path query, a body or any issue text.
 */

export const FLOWS = ['discovery', 'conformance', 'reconciler', 'agent', 'publication'] as const;
export type Flow = (typeof FLOWS)[number];

export type EndpointClass =
  | 'search'
  | 'search_comments'
  | 'changelog_bulk'
  | 'changelog'
  | 'issue_bulk'
  | 'issue'
  | 'comments'
  | 'comment'
  | 'permissions_check'
  | 'mypermissions'
  | 'user_search'
  | 'myself'
  | 'project_statuses'
  | 'statuses'
  | 'fields'
  | 'project'
  | 'other';

const CLASSES: readonly (readonly [RegExp, EndpointClass])[] = [
  [/^\/rest\/api\/3\/search\/jql$/, 'search'],
  [/^\/rest\/api\/3\/changelog\/bulkfetch$/, 'changelog_bulk'],
  [/^\/rest\/api\/3\/issue\/bulkfetch$/, 'issue_bulk'],
  [/^\/rest\/api\/3\/issue\/[^/]+\/changelog$/, 'changelog'],
  [/^\/rest\/api\/3\/issue\/[^/]+\/comment$/, 'comments'],
  [/^\/rest\/api\/3\/issue\/[^/]+\/comment\/[^/]+$/, 'comment'],
  [/^\/rest\/api\/3\/issue\/[^/]+$/, 'issue'],
  [/^\/rest\/api\/3\/permissions\/check$/, 'permissions_check'],
  [/^\/rest\/api\/3\/mypermissions$/, 'mypermissions'],
  [/^\/rest\/api\/3\/user(\/assignable|\/permission)?\/search$/, 'user_search'],
  [/^\/rest\/api\/3\/myself$/, 'myself'],
  [/^\/rest\/api\/3\/project\/[^/]+\/statuses$/, 'project_statuses'],
  [/^\/rest\/api\/3\/(statuses(\/search)?|status)$/, 'statuses'],
  [/^\/rest\/api\/3\/field(\/search)?$/, 'fields'],
  [/^\/rest\/api\/3\/project\/[^/]+$/, 'project'],
];

/** The endpoint class of a request path. `fields=comment` on a search is its own class (suggestions). */
export function endpointClass(path: string): EndpointClass {
  const [base = '', query = ''] = path.split('?');
  const hit = CLASSES.find(([re]) => re.test(base))?.[1] ?? 'other';
  if (hit === 'search' && /(^|&)fields=([^&]*%2C|[^&]*,)?comment(%2C|,|&|$)/.test(query)) return 'search_comments';
  return hit;
}

export interface CallCost {
  /** Top-level returned entities that are not users. */
  readonly objects: number;
  /** Top-level returned user objects (user search, myself). */
  readonly users: number;
  /** User objects embedded in the entities (history and comment authors). */
  readonly authors: number;
  /** Lean reading: 1 + objects + 2 × users. */
  readonly points: number;
  /** With authors: lean + 2 × authors. */
  readonly pointsAuthors: number;
}

const len = (v: unknown): number => asArray(v).length;
const field = (v: unknown, key: string): unknown => (isRecord(v) ? v[key] : undefined);

function commentsIn(issues: unknown): number {
  return asArray(issues).reduce<number>((n, i) => n + len(field(field(field(i, 'fields'), 'comment'), 'comments')), 0);
}

/** Top-level entities and users of one parsed body, by endpoint class. */
function entities(endpoint: EndpointClass, body: unknown): { objects: number; users: number } {
  switch (endpoint) {
    case 'search':
    case 'search_comments':
      return { objects: len(field(body, 'issues')) + commentsIn(field(body, 'issues')), users: 0 };
    case 'changelog_bulk':
      return { objects: asArray(field(body, 'issueChangeLogs')).reduce<number>((n, l) => n + len(field(l, 'changeHistories')), 0), users: 0 };
    case 'changelog':
      return { objects: len(field(body, 'values')), users: 0 };
    case 'issue_bulk':
      return { objects: len(field(body, 'issues')), users: 0 };
    case 'comments':
      return { objects: len(field(body, 'comments')), users: 0 };
    case 'permissions_check':
      return { objects: len(field(body, 'projectPermissions')) + len(field(body, 'globalPermissions')), users: 0 };
    case 'mypermissions': {
      const p = field(body, 'permissions');
      return { objects: isRecord(p) ? Object.keys(p).length : 0, users: 0 };
    }
    case 'user_search':
      return { objects: 0, users: len(body) };
    case 'myself':
      return { objects: 0, users: isRecord(body) ? 1 : 0 };
    default:
      if (Array.isArray(body)) return { objects: body.length, users: 0 };
      for (const key of ['values', 'issues']) if (Array.isArray(field(body, key))) return { objects: len(field(body, key)), users: 0 };
      return { objects: isRecord(body) ? 1 : 0, users: 0 };
  }
}

/** Objects carrying an `accountId` anywhere in the body: user objects. Bounded depth and size. */
function userObjects(v: unknown, depth = 0): number {
  if (depth > 12) return 0;
  if (Array.isArray(v)) return v.reduce<number>((n, x) => n + userObjects(x, depth + 1), 0);
  if (!isRecord(v)) return 0;
  let n = typeof v.accountId === 'string' ? 1 : 0;
  for (const value of Object.values(v)) if (typeof value === 'object' && value !== null) n += userObjects(value, depth + 1);
  return n;
}

/** The derived cost of one call; `body` is `undefined` for a failed call (1 point, no objects). */
export function callCost(endpoint: EndpointClass, body: unknown): CallCost {
  if (body === undefined) return { objects: 0, users: 0, authors: 0, points: 1, pointsAuthors: 1 };
  const { objects, users } = entities(endpoint, body);
  const authors = Math.max(0, userObjects(body) - users);
  const points = 1 + objects + 2 * users;
  return { objects, users, authors, points, pointsAuthors: points + 2 * authors };
}

type HeaderBag = { get(name: string): string | null };
type Headers = HeaderBag | undefined;

/** Points-limit headers M0-03 looked for and did not find (`docs/evidence/jira-points.md`). */
export const POINTS_HEADERS = ['beta-ratelimit-policy', 'beta-ratelimit', 'ratelimit-reason'] as const;

interface Policy {
  readonly name: string;
  readonly params: Readonly<Record<string, number>>;
}

/**
 * The policies of a structured rate-limit header (`"name";q=100;w=1, "other";q=65000;w=3600`): each
 * item's quoted name and its numeric parameters. Anything else is skipped, never thrown on.
 */
export function parsePolicies(value: string | null): Policy[] {
  if (value === null) return [];
  return value.split(',').flatMap((item) => {
    const [head, ...rest] = item.split(';').map((p) => p.trim());
    const name = /^"?([A-Za-z0-9_.:-]{1,64})"?$/.exec(head ?? '')?.[1];
    if (name === undefined) return [];
    const params: Record<string, number> = {};
    for (const p of rest) {
      const m = /^([a-z]+)=(\d+)$/.exec(p);
      if (m !== null) params[m[1] as string] = Number(m[2]);
    }
    return [{ name, params }];
  });
}

const isBurst = (p: Policy): boolean => p.name.includes('burst');

/**
 * The rate-limit headers as counts and a flag for any points header. Every policy is read (BL-01
 * 7723258913): M3-11 saw `q=65000` first in `ratelimit-policy`, which the old first-`q=` read logged
 * as the burst quota. The burst policy (named `…burst…`) gives `burstQuota`; the first other policy
 * gives `pointsPolicy`, `pointsQuota`, `pointsWindowSec` and, from `ratelimit`, `pointsRemaining`.
 * With unnamed or single policies the old reading holds: a lone policy is the burst one.
 */
export function rateHeaders(headers: Headers): {
  burstRemaining?: number;
  burstQuota?: number;
  pointsPolicy?: string;
  pointsQuota?: number;
  pointsRemaining?: number;
  pointsWindowSec?: number;
  pointsHeader: boolean;
} {
  if (headers === undefined) return { pointsHeader: false };
  const remaining = Number(headers.get('x-ratelimit-remaining') ?? NaN);
  const policies = parsePolicies(headers.get('ratelimit-policy'));
  const limits = parsePolicies(headers.get('ratelimit'));
  const burst = policies.find(isBurst) ?? (policies.length === 1 ? policies[0] : undefined);
  const points = policies.find((p) => p !== burst && !isBurst(p));
  const pointsLeft = points === undefined ? undefined : limits.find((l) => l.name === points.name)?.params['r'];
  const num = <K extends string>(key: K, v: number | undefined): Partial<Record<K, number>> => (v !== undefined && Number.isFinite(v) ? ({ [key]: v } as Record<K, number>) : {});
  return {
    ...num('burstRemaining', remaining),
    ...num('burstQuota', burst?.params['q']),
    ...(points === undefined ? {} : { pointsPolicy: points.name }),
    ...num('pointsQuota', points?.params['q']),
    ...num('pointsWindowSec', points?.params['w']),
    ...num('pointsRemaining', pointsLeft),
    pointsHeader: POINTS_HEADERS.some((h) => headers.get(h) !== null),
  };
}

export interface Meter {
  readonly flow: Flow;
  /** The discovery runId, or a generated correlation ID for the other flows. */
  readonly runId: string;
  /** Receives the line's fields; defaults to an info `jira_call` line through `src/adapters/log`. */
  readonly emit?: (fields: LogFields) => void;
  readonly now?: () => number;
}

const defaultEmit = (fields: LogFields): void => log('info', 'jira_call', fields);

/** Emits through a handler's injected `{ event, ...fields }` logger (the consumers' `jsonLog`). */
export const emitVia =
  (sink: (line: Record<string, unknown>) => void) =>
  (fields: LogFields): void =>
    sink({ event: 'jira_call', ...fields });

/** A correlation ID for a flow that has no runId: `chk-`, `rec-`, `agt-` or `pub-` plus a UUID. */
export const correlationId = (prefix: 'chk' | 'rec' | 'agt' | 'pub'): string => `${prefix}-${randomUUID()}`;

type Response = { readonly status: number; readonly headers?: HeaderBag; json(): Promise<unknown> };

/** Runs one call and writes its line once the body is parsed (or the call failed). */
async function meterCall(m: Meter, path: string, call: () => Promise<Response>): Promise<Response> {
  const { emit = defaultEmit, now = Date.now } = m;
  const endpoint = endpointClass(path);
  const started = now();
  const write = (status: number, headers: Headers, body: unknown): void =>
    emit({ runId: m.runId, flow: m.flow, endpoint, httpStatus: status, ...callCost(endpoint, body), pointsSource: 'derived', ...rateHeaders(headers), ms: now() - started });
  let res: Response;
  try {
    res = await call();
  } catch (err: unknown) {
    write(0, undefined, undefined);
    throw err;
  }
  if (res.status < 200 || res.status >= 300) {
    write(res.status, res.headers, undefined);
    return res;
  }
  const parsed = res.json().then(
    (body) => {
      write(res.status, res.headers, body);
      return body;
    },
    (err: unknown) => {
      write(res.status, res.headers, undefined);
      throw err;
    },
  );
  parsed.catch(() => undefined);
  const headers = res.headers;
  return { status: res.status, ...(headers === undefined ? {} : { headers }), json: () => parsed };
}

/** A transport that writes one `jira_call` line per outbound call (retries included when wrapped by `jiraClient`). */
export function metered(transport: JiraTransport, m: Meter): JiraTransport {
  return (req: JiraRequest): Promise<JiraResponse> => meterCall(m, req.path, () => transport(req));
}

/** The same for the permissions adapter's transport (`POST /permissions/check`, M1-05). */
export function meteredPermissions<B>(transport: (body: B) => Promise<Response>, m: Meter): (body: B) => Promise<Response> {
  return (body: B) => meterCall(m, '/rest/api/3/permissions/check', () => transport(body));
}
