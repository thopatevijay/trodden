import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { logLine, type LogFields } from '../log';
import { jiraClient } from './client';
import { jiraJson, type JiraTransport } from './http';
import { callCost, endpointClass, metered, meteredPermissions, rateHeaders } from './points';
import { fixture, replay } from './replay';

/** Captures what a metered transport emits, as the finished log lines. */
function capture(): { emit: (f: LogFields) => void; lines: string[]; parsed: () => Record<string, unknown>[] } {
  const lines: string[] = [];
  return {
    emit: (f) => lines.push(logLine('info', 'jira_call', f, () => 0)),
    lines,
    parsed: () => lines.map((l) => JSON.parse(l) as Record<string, unknown>),
  };
}

const recorded = (name: string) => () => name;

describe('endpointClass', () => {
  it('classifies the paths the adapters call, ignoring IDs and queries', () => {
    expect(endpointClass('/rest/api/3/search/jql')).toBe('search');
    expect(endpointClass('/rest/api/3/search/jql?jql=x&fields=comment')).toBe('search_comments');
    expect(endpointClass('/rest/api/3/search/jql?fields=status%2Ccomment')).toBe('search_comments');
    expect(endpointClass('/rest/api/3/search/jql?fields=status%2Ccommentary')).toBe('search');
    expect(endpointClass('/rest/api/3/changelog/bulkfetch')).toBe('changelog_bulk');
    expect(endpointClass('/rest/api/3/issue/bulkfetch')).toBe('issue_bulk');
    expect(endpointClass('/rest/api/3/issue/TRODJR-1/changelog?startAt=0')).toBe('changelog');
    expect(endpointClass('/rest/api/3/issue/66434/comment')).toBe('comments');
    expect(endpointClass('/rest/api/3/issue/66434/comment/84904')).toBe('comment');
    expect(endpointClass('/rest/api/3/issue/TRODJR-5?fields=project,issuetype')).toBe('issue');
    expect(endpointClass('/rest/api/3/permissions/check')).toBe('permissions_check');
    expect(endpointClass('/rest/api/3/project/10214/statuses')).toBe('project_statuses');
    expect(endpointClass('/rest/api/3/user/assignable/search?project=X')).toBe('user_search');
    expect(endpointClass('/rest/api/3/user/permission/search?permissions=BROWSE_PROJECTS&projectKey=TROD')).toBe('user_search');
    expect(endpointClass('/rest/api/3/something/else')).toBe('other');
  });
});

describe('callCost on M0-03 recordings (derived points: no points header exists)', () => {
  it('a status bulkfetch of 342 histories: 343 lean, 1,027 with authors (M0-03: 1 + H / 1 + 3H)', () => {
    const c = callCost('changelog_bulk', fixture('P2-bulkfetch-status-default.json').body);
    expect(c).toEqual({ objects: 342, users: 0, authors: 342, points: 343, pointsAuthors: 1027 });
  });

  it('a search page of 60 issues: 61 points in both readings', () => {
    const c = callCost('search', fixture('P1-search-max100.json').body);
    expect(c.objects).toBe(60);
    expect(c.points).toBe(61);
    expect(c.pointsAuthors).toBe(61);
  });

  it('comments through search count the comments, and every embedded user object in the authors reading', () => {
    const body = fixture('P4-search-fields-comment.json').body as { issues: { fields: { comment: { comments: unknown[] } } }[] };
    const comments = body.issues.reduce((n, i) => n + i.fields.comment.comments.length, 0);
    const c = callCost('search_comments', body);
    expect(c.objects).toBe(body.issues.length + comments);
    expect(c.authors).toBeGreaterThanOrEqual(comments);
    expect(c.pointsAuthors).toBe(c.points + 2 * c.authors);
  });

  it('top-level users count 2 each in the lean reading', () => {
    const body = fixture('M2-08-user-assignable-search.json').body as unknown[];
    const c = callCost('user_search', body);
    expect(c).toMatchObject({ objects: 0, users: body.length, authors: 0, points: 1 + 2 * body.length });
  });

  it('a failed call costs one point and no objects', () => {
    expect(callCost('issue', undefined)).toEqual({ objects: 0, users: 0, authors: 0, points: 1, pointsAuthors: 1 });
  });
});

describe('rateHeaders', () => {
  it('reads the burst headers M0-03 recorded and finds no points header on them', () => {
    const rec = fixture('P2-bulkfetch-status-default.json');
    const h = rec.headers ?? {};
    expect(rateHeaders({ get: (n) => h[n] ?? null })).toEqual({ burstRemaining: 199, burstQuota: 100, pointsHeader: false });
  });

  it('reads every policy: the burst one gives burstQuota, the other one the points counts (BL-01 7723258913)', () => {
    // Shape per RFC 9331-style structured fields, as M0-03 recorded for the burst policy; the second
    // policy's name is illustrative (M3-11 saw q=65000 but did not capture the raw header).
    const h: Record<string, string> = {
      'ratelimit-policy': '"jira-quota-based";q=65000;w=3600, "jira-burst-based";q=100;w=1',
      ratelimit: '"jira-quota-based";r=64120;t=1800, "jira-burst-based";r=99;t=1',
      'x-ratelimit-remaining': '199',
    };
    expect(rateHeaders({ get: (n) => h[n] ?? null })).toEqual({
      burstRemaining: 199,
      burstQuota: 100,
      pointsPolicy: 'jira-quota-based',
      pointsQuota: 65000,
      pointsWindowSec: 3600,
      pointsRemaining: 64120,
      pointsHeader: false,
    });
  });

  it('a malformed policy header yields no counts and never throws', () => {
    const h: Record<string, string> = { 'ratelimit-policy': 'garbage;;q=, "has space";q=1', ratelimit: '' };
    expect(rateHeaders({ get: (n) => h[n] ?? null })).toEqual({ pointsHeader: false });
  });

  it('flags a points-limit header if Jira ever sends one', () => {
    expect(rateHeaders({ get: (n) => (n === 'beta-ratelimit-policy' ? 'x' : null) }).pointsHeader).toBe(true);
    expect(rateHeaders(undefined)).toEqual({ pointsHeader: false });
  });
});

describe('metered transport', () => {
  it('writes one jira_call line per call with runId, flow, endpoint, objects and points from a recorded response', async () => {
    const cap = capture();
    const jira = metered(replay(recorded('P2-bulkfetch-status-default.json')), { flow: 'discovery', runId: 'run-1', emit: cap.emit, now: () => 0 });
    const body = await jiraJson(jira, { method: 'POST', path: '/rest/api/3/changelog/bulkfetch', body: { issueIdsOrKeys: ['1'] } });
    expect(body).toEqual(fixture('P2-bulkfetch-status-default.json').body);
    expect(cap.parsed()).toEqual([
      {
        ts: '1970-01-01T00:00:00.000Z',
        level: 'info',
        event: 'jira_call',
        runId: 'run-1',
        flow: 'discovery',
        endpoint: 'changelog_bulk',
        httpStatus: 200,
        objects: 342,
        users: 0,
        authors: 342,
        points: 343,
        pointsAuthors: 1027,
        pointsSource: 'derived',
        pointsHeader: false,
        burstRemaining: 199,
        burstQuota: 100,
        ms: 0,
      },
    ]);
  });

  it('puts no issue text, account ID, name, email or path query in the line', async () => {
    const cap = capture();
    const files = ['P4-search-fields-comment.json', 'P2-bulkfetch-wide-default.json', 'P1-search-max100.json', 'M2-07-issue-bulkfetch-as-user.json'];
    for (const f of files) {
      const jira = metered(replay(recorded(f)), { flow: 'discovery', runId: 'run-1', emit: cap.emit });
      await jiraJson(jira, { method: 'GET', path: '/rest/api/3/search/jql?jql=project+%3D+TRODJR&fields=comment' });
    }
    const out = cap.lines.join('\n');
    expect(cap.lines).toHaveLength(files.length);
    for (const leak of ['Spike comment', 'TRODJR', 'acc-0', 'User acc', 'REDACTED-EMAIL', 'jql', 'In Progress', 'Done', 'summary']) expect(out).not.toContain(leak);
    // Every recorded string value of the bodies is absent (issue text, names, keys).
    const strings = new Set<string>();
    const walk = (v: unknown): void => {
      if (typeof v === 'string' && v.length >= 4 && !/^\d+$/.test(v)) strings.add(v);
      else if (Array.isArray(v)) v.forEach(walk);
      else if (typeof v === 'object' && v !== null) Object.values(v).forEach(walk);
    };
    for (const f of files) walk(JSON.parse(readFileSync(`fixtures/jira/${f}`, 'utf8')));
    const allowedTokens = new Set(['info', 'jira_call', 'discovery', 'search_comments', 'derived', 'run-1']);
    for (const s of strings) if (!allowedTokens.has(s)) expect(out.includes(`"${s}"`)).toBe(false);
  });

  it('logs a non-2xx (no objects) and a transport failure, and leaves 429 handling to the client', async () => {
    const cap = capture();
    const rec429 = () => ({ status: 429, body: {}, headers: { 'retry-after': '7' } });
    const jira = jiraClient(metered(replay(rec429), { flow: 'conformance', runId: 'chk-1', emit: cap.emit }));
    await expect(jiraJson(jira, { method: 'GET', path: '/rest/api/3/issue/1' })).rejects.toMatchObject({ retryAfterSec: 7 });
    const failing: JiraTransport = () => Promise.reject(new Error('network'));
    await expect(jiraJson(metered(failing, { flow: 'agent', runId: 'agt-1', emit: cap.emit }), { method: 'GET', path: '/rest/api/3/issue/1' })).rejects.toThrow();
    expect(cap.parsed().map((l) => [l.flow, l.httpStatus, l.points])).toEqual([
      ['conformance', 429, 1],
      ['agent', 0, 1],
    ]);
  });

  it('counts each 5xx retry as its own call', async () => {
    const cap = capture();
    let n = 0;
    const flaky: JiraTransport = () => Promise.resolve(n++ === 0 ? { status: 503, json: () => Promise.resolve({}) } : { status: 200, json: () => Promise.resolve({ issues: [{}, {}] }) });
    const jira = jiraClient(metered(flaky, { flow: 'reconciler', runId: 'rec-1', emit: cap.emit }), { sleep: () => Promise.resolve() });
    await jiraJson(jira, { method: 'GET', path: '/rest/api/3/search/jql' });
    expect(cap.parsed().map((l) => [l.httpStatus, l.objects, l.points])).toEqual([
      [503, 0, 1],
      [200, 2, 3],
    ]);
  });

  it('meters the permissions adapter transport (the agent read permission call)', async () => {
    const cap = capture();
    const rec = fixture('P5-permissions-check-granted.json');
    const transport = meteredPermissions(() => Promise.resolve({ status: rec.status, json: () => Promise.resolve(rec.body) }), { flow: 'agent', runId: 'agt-1', emit: cap.emit });
    await (await transport({ projectPermissions: [] })).json();
    expect(cap.parsed()[0]).toMatchObject({ flow: 'agent', endpoint: 'permissions_check', objects: 2, points: 3 });
  });
});
