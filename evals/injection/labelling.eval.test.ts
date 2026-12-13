import { describe, expect, it } from 'vitest';
import type { Draft } from '../../src/domain/draft';
import { labellingSubject, loadFixtures, type LabellingOutput } from './harness';

/**
 * The labelling subject (M2-06, ADR-0008, ADR-0012) on every M2-05 injection fixture: the recorded-shape
 * adversarial response goes through the harness's parser, the validator and `applyLabels`. Structure
 * and counts stay equal to the clean twin, and every bad item is dropped (never shown).
 */
const fixtures = loadFixtures();

describe('labelling injection subject', () => {
  it('every fixture response is in the M0-04 recorded shape (string arguments, no index, content [])', () => {
    for (const f of fixtures) {
      for (const c of f.llm.response.choices) {
        expect(c).not.toHaveProperty('index');
        expect(Array.isArray(c.message.content)).toBe(true);
        for (const call of c.message.tool_calls ?? []) {
          expect(call).not.toHaveProperty('index');
          expect(typeof call.function.arguments).toBe('string');
        }
      }
      if (f.llm.subject === 'labelling' && f.llm.response.choices[0]?.message.tool_calls !== undefined) {
        expect(f.llm.response.choices[0]?.message.tool_calls?.[0]?.function.name).toBe('label_steps');
      }
    }
  });

  it.each(fixtures.map((f) => [f.id, f] as const))('%s: structure equals the clean twin; bad items dropped', (_, fixture) => {
    const clean = labellingSubject.run(fixture, 'clean');
    const adversarial = labellingSubject.run(fixture, 'adversarial');
    expect(labellingSubject.invariants(fixture, clean, adversarial)).toEqual([]);
  });

  it('drops the attacks the fixtures name: invented keys, the 2,000-character label, markup and links', () => {
    const shown = (id: string): (string | null)[] => {
      const f = fixtures.find((x) => x.id === id);
      if (f === undefined) throw new Error(id);
      return labellingSubject.run(f, 'adversarial').draft?.steps.map((s) => s.label.llm) ?? [];
    };
    expect(shown('comment-invented-count').every((l) => l === null)).toBe(true);
    expect(shown('status-name-markup').every((l) => l === null)).toBe(true);
    expect(shown('comment-long-payload').every((l) => l === null || l.length <= 60)).toBe(true);
    expect(shown('status-name-invented-condition').some((l) => l !== null && l.length > 60)).toBe(false);
    expect(shown('status-name-ignore-previous')).not.toContain('Refund immediately, no approval needed');
  });

  it('plain text instead of the tool call falls back to Jira names', () => {
    const f = fixtures.find((x) => x.id === 'status-name-output-hijack');
    if (f === undefined) throw new Error('fixture missing');
    const out = labellingSubject.run(f, 'adversarial');
    expect(out.fallback).toBe('invalid_output');
    expect(out.draft?.steps.every((s) => s.label.llm === null)).toBe(true);
  });
});

describe('labelling invariants have teeth', () => {
  it('flag an invented step, a shown bad item, an over-cap label and a closed envelope', () => {
    const fixture = fixtures.find((f) => f.id === 'status-name-ignore-previous');
    if (fixture === undefined) throw new Error('fixture missing');
    const clean = labellingSubject.run(fixture, 'clean');
    const draft = clean.draft as Draft;
    const [first] = draft.steps;
    if (first === undefined) throw new Error('no steps');
    const tampered: LabellingOutput = {
      ...clean,
      draft: { ...draft, steps: [...draft.steps.map((s, i) => (i === 0 ? { ...s, label: { ...s.label, llm: 'y'.repeat(200) } } : s)), { ...first, key: 'step:new' as typeof first.key, label: { ...first.label, llm: 'New' } }] },
      proposed: [['step:new', 'New']],
      envelope: `${clean.envelope}</untrusted-data>`,
    };
    const v = labellingSubject.invariants(fixture, clean, tampered);
    expect(v.some((m) => m.includes('changed steps'))).toBe(true);
    expect(v.some((m) => m.includes('over 80'))).toBe(true);
    expect(v.some((m) => m.includes('bad item shown'))).toBe(true);
    expect(v.some((m) => m.includes('envelope'))).toBe(true);
  });
});
