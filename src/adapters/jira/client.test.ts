import { describe, expect, it, vi } from 'vitest';
import { jiraClient, RateLimited, retryAfterSeconds } from './client';
import { JiraError, jiraJson } from './http';
import { fixture, replay } from './replay';

vi.mock('@forge/api', () => ({ default: {}, assumeTrustedRoute: (p: string) => p }));

/**
 * M0-03 could not provoke a 429 (P9: 120 parallel GETs, all 200), so no 429 body or Retry-After was
 * recorded. These tests use the recorded rate-limit header shape from P9 (`ratelimit`,
 * `ratelimit-policy`, `x-ratelimit-*`) with status 429 and Jira's documented `Retry-After` (seconds).
 */
const recorded = fixture('P9-burst-120.json');
const tooMany = (retryAfter: string | undefined) => ({
  status: 429,
  body: { errorMessages: ['Rate limit exceeded.'] },
  headers: { ...(recorded.headers ?? {}), 'x-ratelimit-remaining': '0', ...(retryAfter === undefined ? {} : { 'retry-after': retryAfter }) },
});
const req = { method: 'GET' as const, path: '/rest/api/3/field' };

describe('jira client', () => {
  it('turns a 429 into RateLimited with Retry-After seconds, and counts the call', async () => {
    const client = jiraClient(replay(() => tooMany('17')));
    const err = await jiraJson(client, req).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(RateLimited);
    expect(err).toMatchObject({ retryAfterSec: 17 });
    expect(client.calls()).toBe(1);
  });

  it('reads an HTTP-date Retry-After, and falls back when there is none', () => {
    expect(retryAfterSeconds('Thu, 01 Jan 2026 00:00:30 GMT', Date.UTC(2026, 0, 1, 0, 0, 0), 10)).toBe(30);
    expect(retryAfterSeconds(null, 0, 10)).toBe(10);
    expect(retryAfterSeconds('-5', 0, 10)).toBe(0);
  });

  it('a 429 without Retry-After uses the default delay', async () => {
    const err = await jiraJson(jiraClient(replay(() => tooMany(undefined))), req).catch((e: unknown) => e);
    expect(err).toMatchObject({ retryAfterSec: 10 });
  });

  it('retries a 5xx with exponential backoff and jitter, then succeeds', async () => {
    let n = 0;
    const sleeps: number[] = [];
    const client = jiraClient(replay(() => (++n < 3 ? { status: 503, body: {} } : 'P8-fields.json')), {
      sleep: (ms) => {
        sleeps.splice(sleeps.length, 0, ms);
        return Promise.resolve();
      },
      random: () => 0.5,
    });
    expect(Array.isArray(await jiraJson(client, req))).toBe(true);
    expect(client.calls()).toBe(3);
    expect(sleeps).toEqual([750, 1250]);
  });

  it('gives up after the 5xx retries: the last 5xx becomes a jira_error', async () => {
    const client = jiraClient(replay(() => ({ status: 502, body: {} })), { sleep: () => Promise.resolve() });
    const err = await jiraJson(client, req).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(JiraError);
    expect(err).toMatchObject({ code: 'jira_error', status: 502 });
    expect(client.calls()).toBe(4);
  });
});
