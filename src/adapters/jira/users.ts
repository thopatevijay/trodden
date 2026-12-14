import api, { route } from '@forge/api';
import { consoleSink, logLine } from '../log';

/**
 * Jira user objects at the boundary (ADR-0026). Every user object Jira returns (authors, assignees,
 * leads, approvers) is reduced to `{ accountId }` before it reaches the domain or storage:
 * `emailAddress`, `displayName`, `avatarUrls`, `timeZone` and the rest are dropped here.
 * Names are only ever looked up at read time, as the viewing user, and are never stored.
 */

export interface AccountRef {
  readonly accountId: string;
}

/** A user object reduced to its account ID; `null` when the value is not a user object. */
export function toAccountRef(user: unknown): AccountRef | null {
  if (typeof user !== 'object' || user === null) return null;
  const id = (user as { accountId?: unknown }).accountId;
  return typeof id === 'string' && id !== '' ? { accountId: id } : null;
}

/**
 * Deep copy of a Jira response in which every object carrying `accountId` is replaced by
 * `{ accountId }`. Use it on any Jira body before mapping it into domain values.
 */
export function stripUsers(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(stripUsers);
  if (typeof value !== 'object' || value === null) return value;
  const ref = toAccountRef(value);
  if (ref !== null) return ref;
  return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, stripUsers(v)]));
}

/** `GET /rest/api/3/user/bulk` accepts several `accountId` params; 50 per call keeps URLs short. */
export const NAMES_PER_CALL = 50;
export const DEFAULT_NAMES_TIMEOUT_MS = 5_000;

/** One bulk lookup as the user; tests pass a fake. */
export type UsersTransport = (accountIds: readonly string[]) => Promise<{ readonly status: number; json(): Promise<unknown> }>;

export interface NameLookupOptions {
  readonly transport?: UsersTransport;
  readonly timeoutMs?: number;
  readonly log?: (line: string) => void;
}

const asUserTransport: UsersTransport = (accountIds) => {
  const params = new URLSearchParams(accountIds.map((id): [string, string] => ['accountId', id]));
  params.set('maxResults', String(NAMES_PER_CALL));
  return api.asUser().requestJira(route`/rest/api/3/user/bulk?${params}`, { headers: { Accept: 'application/json' } });
};

/** The same lookup as the app, for queue consumers that have no user (M3-06's Teamwork Graph copy). */
export const asAppUsersTransport: UsersTransport = (accountIds) => {
  const params = new URLSearchParams(accountIds.map((id): [string, string] => ['accountId', id]));
  params.set('maxResults', String(NAMES_PER_CALL));
  return api.asApp().requestJira(route`/rest/api/3/user/bulk?${params}`, { headers: { Accept: 'application/json' } });
};

function chunks<T>(items: readonly T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

async function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error('TIMEOUT')), ms);
  });
  try {
    return await Promise.race([p, timeout]);
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Display names for account IDs, looked up as the viewing user at read time. Held in memory only.
 * Fails soft: on any error the affected IDs have no name, and the caller shows roles instead.
 */
export async function lookupNames(accountIds: readonly string[], options: NameLookupOptions = {}): Promise<Map<string, string>> {
  const { transport = asUserTransport, timeoutMs = DEFAULT_NAMES_TIMEOUT_MS, log = consoleSink } = options;
  const names = new Map<string, string>();
  const ids = [...new Set(accountIds.filter((id) => id !== '' && id !== 'erased'))];
  for (const batch of chunks(ids, NAMES_PER_CALL)) {
    try {
      const res = await withTimeout(transport(batch), timeoutMs);
      if (res.status !== 200) throw new Error(`HTTP_${res.status}`);
      const body = (await res.json()) as { values?: unknown };
      for (const u of Array.isArray(body.values) ? (body.values as unknown[]) : []) {
        const id = toAccountRef(u)?.accountId;
        const name = (u as { displayName?: unknown }).displayName;
        if (id !== undefined && typeof name === 'string' && name.trim() !== '') names.set(id, name);
      }
    } catch (err: unknown) {
      log(logLine('warn', 'user_names_failed', { code: err instanceof Error ? err.message : 'UNKNOWN', count: batch.length }));
    }
  }
  return names;
}
