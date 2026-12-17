import { commentText, type FetchedComment } from '../../domain/suggestions';
import { parseIssueId } from '../../domain/ids';
import { asArray, asString, isRecord, JiraError, jiraJson, type JiraTransport } from './http';

/**
 * Comments for suggestions (M3-08, ADR-0012, ADR-0020, ADR-0026), REST v3:
 * - `fetchCaseComments`: the sampled cases' comments, as the app, in the consumer. Text stays in memory
 *   and goes only to the LLM envelope; it is never stored or logged.
 * - `fetchCommentText`: one comment by ID, as the user, when a quote is shown or accepted. No access, a
 *   deleted comment or any other Jira error is `null` ("not found" for that source, ADR-0011).
 * - Both skip a comment with `visibility` set (role- or group-restricted), see `isRestricted`.
 * A 429 is not caught here: the pipeline client throws `RateLimited` and the consumer requeues.
 */

/** Comments read per case, oldest first. */
export const COMMENTS_PER_CASE = 5;
/** Comment characters sent to the model per run (about 10k tokens). */
export const COMMENT_CHARS_MAX = 40_000;
export const COMMENT_TIMEOUT_MS = 8_000;

const ID = /^[0-9]{1,18}$/;

/**
 * A comment Jira restricts to a role or group carries `visibility`. Such a comment never becomes a
 * suggestion source or a quote: the quote would reach agent surfaces behind the project Browse check
 * only, wider than the comment's audience (BL-01 7731415840).
 */
const isRestricted = (c: Record<string, unknown>): boolean => c.visibility !== undefined && c.visibility !== null;

export const commentsPath = (issueId: string): string => `/rest/api/3/issue/${issueId}/comment?startAt=0&maxResults=${COMMENTS_PER_CASE}&orderBy=created`;
export const commentPath = (issueId: string, commentId: string): string => `/rest/api/3/issue/${issueId}/comment/${commentId}`;

function parseComments(issueId: string, raw: unknown): FetchedComment[] {
  const list = isRecord(raw) ? asArray(raw.comments) : [];
  return list.flatMap((c) => {
    if (!isRecord(c) || isRestricted(c)) return [];
    const commentId = asString(c.id);
    const text = commentText(c.body);
    return commentId === null || !ID.test(commentId) || text === '' ? [] : [{ issueId, commentId, text }];
  });
}

/**
 * The comments of `issueIds`, in order, until `COMMENT_CHARS_MAX` characters. A case Jira refuses
 * (404/403) is skipped; a timeout or a 429 propagates.
 */
export async function fetchCaseComments(jira: JiraTransport, issueIds: readonly string[], timeoutMs = COMMENT_TIMEOUT_MS): Promise<FetchedComment[]> {
  const out: FetchedComment[] = [];
  let chars = 0;
  for (const id of issueIds) {
    const issueId = parseIssueId(id);
    if (issueId === null) continue;
    let raw: unknown;
    try {
      raw = await jiraJson(jira, { method: 'GET', path: commentsPath(issueId) }, timeoutMs);
    } catch (err: unknown) {
      if (err instanceof JiraError && (err.code === 'not_found' || err.code === 'forbidden')) continue;
      throw err;
    }
    for (const c of parseComments(issueId, raw)) {
      if (chars + c.text.length > COMMENT_CHARS_MAX) return out;
      chars += c.text.length;
      out.push(c);
    }
  }
  return out;
}

/** One comment's plain text as the caller of `jira` sees it, or null. */
export async function fetchCommentText(jira: JiraTransport, issueId: string, commentId: string, timeoutMs = COMMENT_TIMEOUT_MS): Promise<string | null> {
  if (!ID.test(issueId) || !ID.test(commentId)) return null;
  try {
    const raw = await jiraJson(jira, { method: 'GET', path: commentPath(issueId, commentId) }, timeoutMs);
    return isRecord(raw) && asString(raw.id) === commentId && !isRestricted(raw) ? commentText(raw.body) : null;
  } catch {
    return null;
  }
}
