import { describe, expect, it } from 'vitest';
import recorded from '../../../fixtures/runs/TRODJR-run-result.json';
import type { Draft } from '../draft';
import { buildVersionSteps, checkLabel, OWNER_LABEL_MAX, parseEdits } from './version';

/** The recorded TRODJR run_result (M0-03 recordings → collector → resultFor), via the JSON fixture. */
const DRAFT = (recorded as unknown as { draft: Draft }).draft;
const KEYS = DRAFT.steps.map((s) => s.key);
const DONE = 'status:10002';
const IN_PROGRESS = 'status:3';

function build(raw: unknown) {
  const edits = parseEdits(raw, KEYS);
  if (!edits.ok) throw new Error(edits.error);
  const v = buildVersionSteps(DRAFT, edits.edits);
  if (!v.ok) throw new Error(v.error);
  return v.steps;
}

describe('buildVersionSteps on the recorded TRODJR run_result', () => {
  it('copies steps, teams, support and evidence from the run; labels are owner, else LLM, else Jira name', () => {
    const v = build({ wording: { [DONE]: 'Refund closed' } });
    expect(v.schema).toBe(1);
    expect(v.N).toBe(60);
    expect(v.runId).toBe('run-trodjr');
    expect(v.steps.map((s) => [s.key, s.support.n, s.support.N, s.label.source])).toEqual([
      ['status:10032', 60, 60, 'deterministic'],
      ['status:10033', 60, 60, 'deterministic'],
      [DONE, 60, 60, 'owner'],
      [IN_PROGRESS, 30, 60, 'deterministic'],
    ]);
    expect(v.steps.find((s) => s.key === DONE)?.label).toEqual({ owner: 'Refund closed', llm: null, source: 'owner' });
    for (const s of v.steps) expect(s.evidenceKeys).toEqual(DRAFT.steps.find((d) => d.key === s.key)?.evidenceKeys);
    expect(v.branches).toEqual(DRAFT.branches);
    expect(v.rejected).toEqual([]);
    expect(JSON.stringify(v)).not.toMatch(/Backlog|Selected for Development|"Done"/);
  });

  it('an edit cannot change support, evidence, teams or rules: extra fields in edits are ignored or rejected', () => {
    const plain = build({});
    const sneaky = build({ wording: { [DONE]: 'Done' }, support: { [DONE]: { n: 1, N: 1 } }, evidenceKeys: [] });
    expect(sneaky.steps.map((s) => [s.support, s.evidenceKeys, s.team])).toEqual(plain.steps.map((s) => [s.support, s.evidenceKeys, s.team]));
    expect(parseEdits({ wording: { [DONE]: { n: 1 } } }, KEYS)).toEqual({ ok: false, error: 'bad_edits' });
  });

  it('a rejected step is left out with its branch rule, and listed in rejected', () => {
    const v = build({ rejected: [IN_PROGRESS] });
    expect(v.steps.map((s) => s.key)).toEqual(['status:10032', 'status:10033', DONE]);
    expect(v.branches).toEqual([]);
    expect(v.rejected).toEqual([IN_PROGRESS]);
    const all = parseEdits({ rejected: KEYS }, KEYS);
    if (!all.ok) throw new Error(all.error);
    expect(buildVersionSteps(DRAFT, all.edits)).toEqual({ ok: false, error: 'nothing_to_approve' });
  });
});

describe('edit validation (ADR-0012)', () => {
  it('rejects a label over 80 characters, a newline or control character, and an empty label', () => {
    expect(checkLabel('x'.repeat(OWNER_LABEL_MAX))).toEqual({ ok: true, label: 'x'.repeat(80) });
    expect(checkLabel('x'.repeat(OWNER_LABEL_MAX + 1))).toEqual({ ok: false, error: 'label_too_long' });
    expect(checkLabel('Line one\nline two')).toEqual({ ok: false, error: 'label_not_plain' });
    expect(checkLabel('tab\there')).toEqual({ ok: false, error: 'label_not_plain' });
    expect(checkLabel(`sep${String.fromCodePoint(0x2028)}x`)).toEqual({ ok: false, error: 'label_not_plain' });
    expect(checkLabel('   ')).toEqual({ ok: false, error: 'label_empty' });
    expect(checkLabel('  Check refund policy  ')).toEqual({ ok: true, label: 'Check refund policy' });
    expect(parseEdits({ wording: { [DONE]: 'y'.repeat(81) } }, KEYS)).toEqual({ ok: false, error: 'label_too_long' });
    expect(parseEdits({ wording: { [DONE]: 'a\nb' } }, KEYS)).toEqual({ ok: false, error: 'label_not_plain' });
  });

  it('rejects an edit naming an unknown step key, in wording or in rejected', () => {
    expect(parseEdits({ wording: { 'status:999': 'x' } }, KEYS)).toEqual({ ok: false, error: 'unknown_step' });
    expect(parseEdits({ rejected: ['status:999'] }, KEYS)).toEqual({ ok: false, error: 'unknown_step' });
    expect(parseEdits({ wording: { __proto__: 'x' } }, KEYS)).toEqual({ ok: true, edits: { wording: {}, rejected: [] } });
    expect(parseEdits('nope', KEYS)).toEqual({ ok: false, error: 'bad_edits' });
    expect(parseEdits({ rejected: [1] }, KEYS)).toEqual({ ok: false, error: 'bad_edits' });
  });

  it('a label with markup is kept as text (rendered as text, never as markup)', () => {
    expect(checkLabel('<b>Refund</b> [link](x)')).toEqual({ ok: true, label: '<b>Refund</b> [link](x)' });
  });
});
