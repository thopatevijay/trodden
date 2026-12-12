import { RateLimited, type JiraRequest, type JiraResponse, type JiraTransport } from './http';

/**
 * The pipeline's Jira client (ADR-0005, ADR-0020): wraps a transport so every call is counted, a 429
 * becomes a typed `RateLimited { retryAfterSec }` (the consumer requeues; it never sleeps through a
 * rate limit), and a 5xx is retried in-call with exponential backoff and jitter. Timeouts stay in
 * `jiraJson` (http.ts).
 */
export { RateLimited } from './http';

export interface ClientOptions {
  /** 5xx retries after the first attempt. */
  readonly serverRetries?: number;
  /** Base backoff; attempt n waits base × 2^n plus up to `base` of jitter. */
  readonly backoffMs?: number;
  /** Retry-After to assume when a 429 carries none. */
  readonly defaultRetryAfterSec?: number;
  readonly sleep?: (ms: number) => Promise<void>;
  readonly random?: () => number;
  readonly now?: () => number;
}

export const DEFAULTS = { serverRetries: 3, backoffMs: 500, defaultRetryAfterSec: 10 } as const;

export interface CountingTransport extends JiraTransport {
  /** Jira calls made through this transport, retries included. */
  readonly calls: () => number;
}

/** `Retry-After` as seconds: an integer, or an HTTP date relative to now; never negative. */
export function retryAfterSeconds(header: string | null | undefined, now: number, fallback: number): number {
  if (header === null || header === undefined || header.trim() === '') return fallback;
  const n = Number(header.trim());
  if (Number.isFinite(n)) return Math.max(0, Math.ceil(n));
  const at = Date.parse(header);
  return Number.isNaN(at) ? fallback : Math.max(0, Math.ceil((at - now) / 1000));
}

const realSleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

export function jiraClient(transport: JiraTransport, options: ClientOptions = {}): CountingTransport {
  const { serverRetries = DEFAULTS.serverRetries, backoffMs = DEFAULTS.backoffMs, defaultRetryAfterSec = DEFAULTS.defaultRetryAfterSec } = options;
  const { sleep = realSleep, random = Math.random, now = Date.now } = options;
  let calls = 0;
  const call = async (req: JiraRequest): Promise<JiraResponse> => {
    for (let attempt = 0; ; attempt++) {
      calls++;
      const res = await transport(req);
      if (res.status === 429) throw new RateLimited(retryAfterSeconds(res.headers?.get('retry-after'), now(), defaultRetryAfterSec), req.path);
      if (res.status < 500 || attempt >= serverRetries) return res;
      await sleep(backoffMs * 2 ** attempt + Math.floor(random() * backoffMs));
    }
  };
  return Object.assign(call, { calls: () => calls });
}
