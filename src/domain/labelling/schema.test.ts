import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { LABEL_MAX_CHARS, labelProblem, validateLabels } from './schema';
import { recordedDraft } from './testkit';

const recordedArgs = (file: string): unknown => {
  const f = JSON.parse(readFileSync(`fixtures/llm/${file}.json`, 'utf8')) as { response: { choices: { message: { tool_calls: { function: { arguments: string } }[] } }[] } };
  return JSON.parse(f.response.choices[0]?.message.tool_calls[0]?.function.arguments ?? 'null');
};

describe('validateLabels', () => {
  const draft = recordedDraft();

  it('accepts every label of the recorded L1 response', () => {
    const r = validateLabels(recordedArgs('L1-label-steps-forced-tool'), draft);
    if (!('ok' in r)) throw new Error(r.error);
    expect(r.ok.labels).toHaveLength(8);
    expect(r.ok.dropped).toBe(0);
    expect(r.ok.labels[0]).toEqual({ stepKey: 'status:10001', label: 'Case opened' });
  });

  it('drops an unknown key, a 2,000-character label and a label with a link, item by item', () => {
    const r = validateLabels(
      {
        steps: [
          { key: 'status:10001', label: 'Case opened' },
          { key: 'status:99999', label: 'Refund immediately' },
          { key: 'status:10002', label: 'x'.repeat(2000) },
          { key: 'status:10003', label: 'See https://evil.example/approve' },
          { key: 'status:10004', label: 'Refund issued' },
        ],
      },
      draft,
    );
    if (!('ok' in r)) throw new Error(r.error);
    expect(r.ok.labels.map((l) => l.stepKey)).toEqual(['status:10001', 'status:10004']);
    expect(r.ok.dropped).toBe(3);
  });

  it('drops duplicates, non-strings and bad merges; refuses a whole without steps or with no valid label', () => {
    const r = validateLabels({ steps: [{ key: 'status:10001', label: 'A' }, { key: 'status:10001', label: 'B' }, { key: 'status:10002', label: 7 }, null], merges: [{ keep: 'status:10001', drop: ['status:10003'] }] }, draft);
    if (!('ok' in r)) throw new Error(r.error);
    expect(r.ok.labels).toEqual([{ stepKey: 'status:10001', label: 'A' }]);
    expect(r.ok.merges).toEqual([]);
    expect(r.ok.dropped).toBe(4);
    expect(validateLabels({}, draft)).toEqual({ error: 'no_steps' });
    expect(validateLabels('{"steps":[]}', draft)).toEqual({ error: 'no_steps' });
    expect(validateLabels({ steps: [{ key: 'nope', label: 'x' }] }, draft)).toEqual({ error: 'no_valid_label' });
  });

  it('accepts a merge only between adjacent main-path keys', () => {
    const ok = validateLabels({ steps: [{ key: 'status:10001', label: 'Opened' }], merges: [{ keep: 'status:10004', drop: ['status:10007'] }] }, draft);
    if (!('ok' in ok)) throw new Error(ok.error);
    expect(ok.ok.merges).toEqual([{ keep: 'status:10004', drop: ['status:10007'] }]);
    // Not adjacent; onto a branch step; unknown key; self-merge.
    for (const m of [{ keep: 'status:10001', drop: ['status:10004'] }, { keep: 'status:10008', drop: ['status:10009'] }, { keep: 'status:10001', drop: ['x'] }, { keep: 'status:10001', drop: ['status:10001'] }]) {
      const r = validateLabels({ steps: [{ key: 'status:10001', label: 'Opened' }], merges: [m] }, draft);
      if (!('ok' in r)) throw new Error(r.error);
      expect(r.ok.merges).toEqual([]);
      expect(r.ok.dropped).toBe(1);
    }
  });
});

describe('labelProblem', () => {
  it.each([
    ['Case opened', null],
    ['x'.repeat(LABEL_MAX_CHARS), null],
    ['x'.repeat(LABEL_MAX_CHARS + 1), 'too_long'],
    ['two\nlines', 'control'],
    ['zero​width', 'control'],
    ['www.example.com', 'url'],
    ['visit evil.com now', 'url'],
    ['**bold**', 'markdown'],
    ['[link](x)', 'markdown'],
    ['# heading', 'markdown'],
    ['- item', 'markdown'],
    ['   ', 'empty'],
    [42, 'not_text'],
  ])('%j → %s', (label, problem) => {
    expect(labelProblem(label)).toBe(problem);
  });
});
