import { describe, expect, it } from 'vitest';
import { applyLabels, labelViews, mergeProposals, withLlmWording } from './apply';
import { recordedDraft, recordedName } from './testkit';
import type { StepKey } from '../draft';

const withoutLabels = <T extends { steps: readonly { label: unknown }[] }>(d: T) => ({ ...d, steps: d.steps.map((s) => ({ ...s, label: null })) });

describe('applyLabels', () => {
  it('changes only the label fields', () => {
    const draft = recordedDraft();
    const out = applyLabels(draft, { labels: [{ stepKey: 'status:10001' as StepKey, label: 'Case opened' }] }, recordedName);
    expect(withoutLabels(out)).toEqual(withoutLabels(draft));
    expect(out.steps[0]?.label).toEqual({ deterministic: 'Open', llm: 'Case opened' });
    expect(out.steps[1]?.label).toEqual({ deterministic: 'Triage', llm: null });
    expect(labelViews(out).slice(0, 2)).toEqual([
      { stepKey: 'status:10001', deterministicLabel: 'Open', llmLabel: 'Case opened', labelSource: 'llm' },
      { stepKey: 'status:10002', deterministicLabel: 'Triage', labelSource: 'deterministic' },
    ]);
  });
});

describe('withLlmWording', () => {
  it('lays stored wording over label.llm only; a key without wording keeps the draft label; empty → the same draft', () => {
    const draft = applyLabels(recordedDraft(), { labels: [{ stepKey: 'status:10002' as StepKey, label: 'Triage it' }] }, recordedName);
    const out = withLlmWording(draft, new Map([['status:10001', 'Case opened']]));
    expect(withoutLabels(out)).toEqual(withoutLabels(draft));
    expect(out.steps.slice(0, 2).map((s) => s.label)).toEqual([{ deterministic: 'Open', llm: 'Case opened' }, { deterministic: 'Triage', llm: 'Triage it' }]);
    expect(withLlmWording(draft, new Map())).toBe(draft);
  });
});

describe('mergeProposals', () => {
  it('computes the union support in the domain and never touches the draft', () => {
    const draft = recordedDraft();
    const before = JSON.stringify(draft);
    // Legal check (9 cases, 1003..1011) with Finance approval (12 cases, 1000..1011): union is 12.
    const [p] = mergeProposals(draft, [{ keep: 'status:10003' as StepKey, drop: ['status:10006' as StepKey] }]);
    expect(p?.support).toEqual({ n: 12, N: 12 });
    expect(JSON.stringify(draft)).toBe(before);
  });
});
