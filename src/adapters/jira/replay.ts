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
}

export function fixture(name: string): Recorded {
  const raw = JSON.parse(readFileSync(join('fixtures/jira', name), 'utf8')) as { status?: number; body?: unknown; response?: Recorded };
  return raw.response ?? { status: raw.status ?? 0, body: raw.body };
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
      return Promise.resolve({ status: rec.status, json: () => Promise.resolve(rec.body) });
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
