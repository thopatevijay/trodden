/**
 * Test-only: a `JiraTransport` that answers from M0-03's recorded `fixtures/jira/` files. Never used in
 * the product path. Each route maps a request to a fixture file; unmatched requests fail loudly.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { JiraRequest, JiraTransport } from './http';

export interface Recorded {
  readonly status: number;
  readonly body: unknown;
  /** Response headers as recorded (lower-case names). */
  readonly headers?: Readonly<Record<string, string>>;
}

export function fixture(name: string): Recorded {
  const raw = JSON.parse(readFileSync(join('fixtures/jira', name), 'utf8')) as { status?: number; body?: unknown; headers?: Record<string, string>; response?: Recorded };
  return raw.response ?? { status: raw.status ?? 0, body: raw.body, ...(raw.headers === undefined ? {} : { headers: raw.headers }) };
}

export type Route = (req: JiraRequest) => string | Recorded | null;

/** Replays fixtures; `calls` records every request made. */
export function replay(...routes: Route[]): JiraTransport & { calls: JiraRequest[] } {
  const calls: JiraRequest[] = [];
  const fn = (req: JiraRequest) => {
    calls.splice(calls.length, 0, req);
    for (const route of routes) {
      const hit = route(req);
      if (hit === null) continue;
      const rec = typeof hit === 'string' ? fixture(hit) : hit;
      const headers = Object.fromEntries(Object.entries(rec.headers ?? {}).map(([k, v]) => [k.toLowerCase(), v]));
      return Promise.resolve({ status: rec.status, headers: { get: (n: string) => headers[n.toLowerCase()] ?? null }, json: () => Promise.resolve(rec.body) });
    }
    return Promise.reject(new Error(`no fixture for ${req.method} ${req.path}`));
  };
  return Object.assign(fn, { calls });
}

const bodyOf = (req: JiraRequest): Record<string, unknown> => (typeof req.body === 'object' && req.body !== null ? (req.body as Record<string, unknown>) : {});

/** The recorded TRODJR data: 60 resolved Tasks, their status changelog, the project and its statuses. */
export const TRODJR: Route[] = [
  (req) => (req.path === '/rest/api/3/search/jql' ? 'P1-search-max100.json' : null),
  (req) => (req.path === '/rest/api/3/changelog/bulkfetch' && bodyOf(req).nextPageToken === undefined ? 'P2-bulkfetch-status-default.json' : null),
  (req) => (/^\/rest\/api\/3\/project\/\d+\/statuses$/.test(req.path) ? 'M1-03-project-statuses.json' : null),
  (req) => (/^\/rest\/api\/3\/project\/\d+$/.test(req.path) ? 'P7-project-without-browse-as-site-admin.json' : null),
];
export const TRODJR_PROJECT = '10214';
export const TRODJR_TASK = '10002';

/**
 * `GET /field/search?id=…` answered from the derived `field-search-ids.json` (values from the recorded
 * P8 field list), keeping only the requested IDs, as Jira filters by `id`.
 */
export const FIELD_SEARCH = (req: { readonly path: string }): Recorded | null => {
  const [base, query = ''] = req.path.split('?');
  if (base !== '/rest/api/3/field/search') return null;
  const ids = new URLSearchParams(query).getAll('id');
  const rec = fixture('field-search-ids.json');
  const all = (rec.body as { values: { id: string }[] }).values;
  const values = all.filter((f) => ids.includes(f.id));
  return { ...rec, body: { ...(rec.body as object), maxResults: ids.length, total: values.length, values } };
};
