import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { commentText, COMMENT_TEXT_MAX, copiesComment, QUOTE_MAX, quoteOf, sampleCases, SAMPLE_MAX, segments, spanProblem, supportOf, validateSuggestions, type FetchedComment } from './index';

const STEPS = new Set(['status:10002', 'status:10003', 'status:10006']);
const C1 = 'Checked the refund history of the account before approving.';
const C2 = 'Looked at the refund history too. Then sent to Finance.';
const COMMENTS: FetchedComment[] = [
  { issueId: '101', commentId: '9001', text: C1 },
  { issueId: '102', commentId: '9002', text: C2 },
  { issueId: '102', commentId: '9003', text: 'Same customer, history checked again.' },
];
const ctx = { stepKeys: STEPS, comments: COMMENTS };
const span = (issueId: string, commentId: string, start: number, end: number) => ({ issueId, commentId, start, end });
const one = (sources: unknown[], extra: Record<string, unknown> = {}) => ({ suggestions: [{ label: 'Check refund history', afterStepKey: 'status:10002', sources, ...extra }] });
const ok = (args: unknown) => {
  const r = validateSuggestions(args, ctx);
  if (!('ok' in r)) throw new Error(r.error);
  return r.ok;
};

describe('validateSuggestions (M3-08)', () => {
  it('keeps a suggestion with a valid span: label, afterStepKey and IDs + offsets only', () => {
    const r = ok(one([span('101', '9001', 0, 33)]));
    expect(r.suggestions).toEqual([{ label: 'Check refund history', afterStepKey: 'status:10002', sources: [{ issueId: '101', commentId: '9001', start: 0, end: 33 }] }]);
    expect(r.dropped).toBe(0);
    expect(JSON.stringify(r)).not.toContain('refund history of');
  });

  it('discards an unknown afterStepKey', () => {
    const r = ok(one([span('101', '9001', 0, 10)], { afterStepKey: 'status:99999' }));
    expect(r.suggestions).toEqual([]);
    expect(r.dropped).toBe(1);
  });

  it('discards out-of-range spans: negative, empty, reversed, past the end, non-integer, unknown comment', () => {
    const bad = [span('101', '9001', -1, 5), span('101', '9001', 5, 5), span('101', '9001', 9, 3), span('101', '9001', 0, C1.length + 1), span('101', '9001', 0.5, 4), span('101', '7777', 0, 4), span('999', '9001', 0, 4), { issueId: 101, commentId: '9001', start: 0, end: 4 }];
    expect(ok(one(bad)).suggestions).toEqual([]);
    for (const b of bad.slice(0, 5)) expect(spanProblem(b, new Map([['101\u00009001', C1.length]]))).toBe('out_of_range');
  });

  it('discards a span longer than 280 characters, keeps one of exactly 280', () => {
    const long = 'x'.repeat(400);
    const c = { stepKeys: STEPS, comments: [{ issueId: '101', commentId: '1', text: long }] };
    const over = validateSuggestions(one([span('101', '1', 0, QUOTE_MAX + 1)]), c);
    const exact = validateSuggestions(one([span('101', '1', 10, 10 + QUOTE_MAX)]), c);
    expect('ok' in over && over.ok.suggestions).toEqual([]);
    expect('ok' in exact && exact.ok.suggestions[0]?.sources[0]).toEqual({ issueId: '101', commentId: '1', start: 10, end: 290 });
  });

  it('drops only the bad spans of a suggestion that also has good ones', () => {
    const r = ok(one([span('101', '9001', 0, 33), span('101', '9001', 0, 999)]));
    expect(r.suggestions[0]?.sources).toHaveLength(1);
    expect(r.dropped).toBe(1);
  });

  it('support is the number of distinct cases with a valid span, never a model number', () => {
    const r = ok(one([span('101', '9001', 0, 20), span('102', '9002', 0, 20), span('102', '9003', 0, 10), span('102', '9002', 0, 20), span('103', '1', 0, 5)], { count: 50, support: 49 }));
    const s = r.suggestions[0];
    expect(s).toBeDefined();
    expect(s?.sources).toHaveLength(3);
    expect(supportOf(s ?? { sources: [] })).toBe(2);
    expect(Object.keys(s ?? {})).toEqual(['label', 'afterStepKey', 'sources']);
  });

  it('refuses labels that are not one plain line of at most 80 characters', () => {
    for (const label of ['', '   ', 'x'.repeat(81), 'two\nlines', 'see https://evil.example', '**bold**', '<b>x</b>', 42]) {
      expect(ok(one([span('101', '9001', 0, 10)], { label })).suggestions).toEqual([]);
    }
    expect(ok(one([span('101', '9001', 0, 10)], { label: 'x'.repeat(80) })).suggestions).toHaveLength(1);
  });

  it('an empty list is valid; a missing list is an error (retry)', () => {
    expect(ok({ suggestions: [] })).toEqual({ suggestions: [], dropped: 0 });
    expect(validateSuggestions({}, ctx)).toEqual({ error: 'no_suggestions' });
    expect(validateSuggestions(null, ctx)).toEqual({ error: 'no_suggestions' });
  });

  it('de-duplicates the same label after the same step', () => {
    const s = { label: 'Check refund history', afterStepKey: 'status:10002', sources: [span('101', '9001', 0, 10)] };
    expect(ok({ suggestions: [s, { ...s, label: 'check refund history' }] }).suggestions).toHaveLength(1);
  });

  it('quoteOf slices a stored span, or null when the comment no longer covers it', () => {
    expect(quoteOf(C1, { start: 0, end: 7 })).toBe('Checked');
    expect(quoteOf('short', { start: 0, end: 7 })).toBeNull();
  });
});

describe('sampleCases (ADR-0020)', () => {
  const ids = Array.from({ length: 120 }, (_, i) => String(10_000 + i));
  it('takes at most 50, deterministically, in ID order', () => {
    const a = sampleCases(ids);
    expect(a).toHaveLength(SAMPLE_MAX);
    expect(sampleCases([...ids].reverse())).toEqual(a);
    expect([...a].sort((x, y) => Number(x) - Number(y))).toEqual(a);
    expect(new Set(a).size).toBe(50);
  });
  it('is spread over the run, not its first 50 issues', () => {
    expect(sampleCases(ids).some((id) => Number(id) >= 10_050)).toBe(true);
  });
  it('takes every case when there are fewer than 50', () => {
    expect(sampleCases(['3', '1', '2', '2'])).toEqual(['1', '2', '3']);
  });
});

describe('commentText (ADF → plain text, deterministic)', () => {
  it('reads the recorded REST v3 comment bodies (fixtures/jira/P4-comments-endpoint.json)', () => {
    const rec = JSON.parse(readFileSync('fixtures/jira/P4-comments-endpoint.json', 'utf8')) as { body: { comments: { body: unknown }[] } };
    expect(commentText(rec.body.comments[0]?.body)).toBe('Spike comment 1 on case 6');
  });
  it('joins blocks with newlines, keeps hard breaks and mentions, caps the length', () => {
    const doc = {
      type: 'doc',
      content: [
        { type: 'paragraph', content: [{ type: 'text', text: 'Asked ' }, { type: 'mention', attrs: { text: '@Finance' } }, { type: 'hardBreak' }, { type: 'text', text: 'line two' }] },
        { type: 'bulletList', content: [{ type: 'listItem', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'item' }] }] }] },
      ],
    };
    expect(commentText(doc)).toBe('Asked @Finance\nline two\nitem');
    expect(commentText({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'y'.repeat(5000) }] }] })).toHaveLength(COMMENT_TEXT_MAX);
    expect(commentText('<b>plain v2</b>')).toBe('<b>plain v2</b>');
    expect(commentText(undefined)).toBe('');
  });
  it('segments carry offsets that slice back to their text', () => {
    const text = 'Checked history. Sent to Finance!\nDone';
    const segs = segments(text);
    expect(segs.map((s) => s.text)).toEqual(['Checked history.', 'Sent to Finance!', 'Done']);
    for (const s of segs) expect(text.slice(s.start, s.end)).toBe(s.text);
  });
});

describe('copiesComment (no comment text outside an accepted quote, ADR-0026)', () => {
  it('discards a label that repeats more than 20 consecutive characters of a comment', () => {
    const r = ok(one([span('101', '9001', 0, 10)], { label: 'checked the refund history of the account' }));
    expect(r.suggestions).toEqual([]);
    expect(copiesComment('Check refund history', COMMENTS)).toBe(false);
    expect(copiesComment('x'.repeat(20), [{ text: 'x'.repeat(40) }])).toBe(false);
    expect(copiesComment('x'.repeat(21), [{ text: 'x'.repeat(40) }])).toBe(true);
  });
});
