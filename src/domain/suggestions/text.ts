/**
 * Comment text for suggestions (M3-08, ADR-0012). A Jira comment body (Atlassian Document Format in
 * REST v3) becomes plain text by one deterministic walk, so the offsets the consumer validated as the
 * app slice the same characters when the resolver re-fetches the comment as the user. Pure: no I/O.
 */

/** The longest comment prefix read; offsets always fall inside it. */
export const COMMENT_TEXT_MAX = 1_000;

const BLOCKS = new Set(['paragraph', 'heading', 'blockquote', 'codeBlock', 'listItem', 'bulletList', 'orderedList', 'panel', 'rule', 'table', 'tableRow', 'tableCell', 'tableHeader', 'mediaSingle', 'expand', 'decisionItem', 'taskItem']);

const rec = (v: unknown): Record<string, unknown> | null => (typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : null);

function inline(node: Record<string, unknown>): string {
  const attrs = rec(node.attrs) ?? {};
  switch (node.type) {
    case 'text':
      return typeof node.text === 'string' ? node.text : '';
    case 'hardBreak':
      return '\n';
    case 'mention':
    case 'emoji':
    case 'status':
      return typeof attrs.text === 'string' ? attrs.text : '';
    default:
      return '';
  }
}

function walk(node: unknown, out: string[]): void {
  const n = rec(node);
  if (n === null) return;
  const content = Array.isArray(n.content) ? (n.content as unknown[]) : null;
  if (content === null) {
    out.push(inline(n));
    return;
  }
  const block = typeof n.type === 'string' && BLOCKS.has(n.type);
  for (const child of content) walk(child, out);
  if (block && out.length > 0 && out[out.length - 1] !== '\n') out.push('\n');
}

/** Plain text of a comment body (ADF object, or a v2 plain string), trimmed and capped at `COMMENT_TEXT_MAX`. */
export function commentText(body: unknown): string {
  if (typeof body === 'string') return body.trim().slice(0, COMMENT_TEXT_MAX);
  const out: string[] = [];
  walk(body, out);
  return out.join('').trim().slice(0, COMMENT_TEXT_MAX);
}

/** Sentence-like segments with their offsets, so the model copies offsets instead of counting characters. */
export function segments(text: string): { start: number; end: number; text: string }[] {
  const out: { start: number; end: number; text: string }[] = [];
  const re = /[^.!?\n]+(?:[.!?]+|\n|$)/g;
  for (let m = re.exec(text); m !== null; m = re.exec(text)) {
    if (m[0].length === 0) {
      re.lastIndex++;
      continue;
    }
    const raw = m[0];
    const lead = raw.length - raw.trimStart().length;
    const body = raw.trim();
    if (body !== '') out.push({ start: m.index + lead, end: m.index + lead + body.length, text: body });
  }
  return out;
}
