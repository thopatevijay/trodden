import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import type { JiraRequest, JiraResponse, JiraTransport } from './http';

vi.mock('@forge/api', () => ({ default: {}, assumeTrustedRoute: (p: string) => p }));

const { COMMENT_CHARS_MAX, commentPath, commentsPath, fetchCaseComments, fetchCommentText } = await import('./comments');
const { jiraClient, RateLimited } = await import('./client');

/** The recorded REST v3 comment list (M0-03 P4, as the app): three ADF comments on one case. */
const P4 = JSON.parse(readFileSync('fixtures/jira/P4-comments-endpoint.json', 'utf8')) as { status: number; body: { comments: { id: string; body: unknown }[] } };

const reply = (status: number, body: unknown, headers: Record<string, string> = {}): Promise<JiraResponse> =>
  Promise.resolve({ status, headers: { get: (n: string) => headers[n] ?? null }, json: () => Promise.resolve(body) });

function transport(routes: Record<string, () => Promise<JiraResponse>>): JiraTransport & { paths: string[] } {
  const paths: string[] = [];
  const t = (req: JiraRequest) => {
    paths.push(req.path);
    const r = routes[req.path];
    return r === undefined ? reply(404, {}) : r();
  };
  return Object.assign(t, { paths });
}

describe('fetchCaseComments (as the app, in the consumer)', () => {
  it('reads the recorded REST v3 bodies into plain text with their IDs', async () => {
    const t = transport({ [commentsPath('66429')]: () => reply(200, P4.body) });
    const out = await fetchCaseComments(t, ['66429']);
    expect(out).toEqual([
      { issueId: '66429', commentId: '84901', text: 'Spike comment 1 on case 6' },
      { issueId: '66429', commentId: '84902', text: 'Spike comment 2 on case 6' },
      { issueId: '66429', commentId: '84903', text: 'Spike comment 3 on case 6' },
    ]);
    expect(t.paths).toEqual(['/rest/api/3/issue/66429/comment?startAt=0&maxResults=5&orderBy=created']);
  });

  it('skips a case Jira refuses (404/403) and non-ID input; never builds a path from text', async () => {
    const t = transport({ [commentsPath('2')]: () => reply(200, P4.body), [commentsPath('3')]: () => reply(403, {}) });
    const out = await fetchCaseComments(t, ['1', '../x', '2', '3']);
    expect(out.map((c) => c.issueId)).toEqual(['2', '2', '2']);
    expect(t.paths).toEqual([commentsPath('1'), commentsPath('2'), commentsPath('3')]);
  });

  it('skips a role- or group-restricted comment (visibility set): never a suggestion source (BL-01 7731415840)', async () => {
    const [c1, c2, c3] = P4.body.comments;
    const body = { comments: [c1, { ...c2, visibility: { type: 'role', value: 'Administrators', identifier: '10002' } }, { ...c3, visibility: { type: 'group', value: 'finance', identifier: 'a1b2' } }] };
    const t = transport({ [commentsPath('66429')]: () => reply(200, body) });
    expect(await fetchCaseComments(t, ['66429'])).toEqual([{ issueId: '66429', commentId: '84901', text: 'Spike comment 1 on case 6' }]);
  });

  it('stops at the character budget', async () => {
    const big = { comments: [{ id: '1', body: 'y'.repeat(1_000) }] };
    const ids = Array.from({ length: 60 }, (_, i) => String(100 + i));
    const t = transport(Object.fromEntries(ids.map((id) => [commentsPath(id), () => reply(200, big)])));
    const out = await fetchCaseComments(t, ids);
    expect(out.reduce((n, c) => n + c.text.length, 0)).toBeLessThanOrEqual(COMMENT_CHARS_MAX);
    expect(out).toHaveLength(40);
  });

  it('a 429 through the pipeline client propagates as RateLimited (the consumer requeues)', async () => {
    const t = jiraClient(transport({ [commentsPath('1')]: () => reply(429, {}, { 'retry-after': '12' }) }));
    await expect(fetchCaseComments(t, ['1'])).rejects.toBeInstanceOf(RateLimited);
  });

  it('times out instead of hanging', async () => {
    const t: JiraTransport = () => new Promise(() => undefined);
    await expect(fetchCaseComments(t, ['1'], 20)).rejects.toMatchObject({ code: 'timeout' });
  });
});

describe('fetchCommentText (as the user, at display time)', () => {
  it('returns the text of the comment by ID, or null when it is missing, forbidden or another comment', async () => {
    const one = P4.body.comments[1];
    const t = transport({ [commentPath('66429', '84902')]: () => reply(200, one), [commentPath('66429', '84903')]: () => reply(200, one), [commentPath('66429', '84909')]: () => reply(403, {}) });
    expect(await fetchCommentText(t, '66429', '84902')).toBe('Spike comment 2 on case 6');
    expect(await fetchCommentText(t, '66429', '84903')).toBeNull();
    expect(await fetchCommentText(t, '66429', '84909')).toBeNull();
    expect(await fetchCommentText(t, '66429', '../1')).toBeNull();
  });

  it('returns null for a restricted comment, so its quote is never shown or accepted (BL-01 7731415840)', async () => {
    const one = { ...P4.body.comments[1], visibility: { type: 'role', value: 'Administrators', identifier: '10002' } };
    const open = { ...P4.body.comments[1], visibility: null };
    const t = transport({ [commentPath('66429', '84902')]: () => reply(200, one), [commentPath('66430', '84902')]: () => reply(200, open) });
    expect(await fetchCommentText(t, '66429', '84902')).toBeNull();
    expect(await fetchCommentText(t, '66430', '84902')).toBe('Spike comment 2 on case 6');
  });
});
