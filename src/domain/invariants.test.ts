import { describe, expect, it } from 'vitest';
import { stepKey, type Draft, type Step, type StepKey } from './draft';
import { activityFromStatus, type ActivityId, type IssueId, type ProcedureId, type RunId, type StatusId } from './ids';
import { validateDraft, validateStep, type Violation } from './invariants';

const act = (statusId: string): ActivityId => activityFromStatus(statusId as StatusId);
const ids = (...xs: string[]): IssueId[] => xs as IssueId[];

const step = (statusId: string, overrides: Partial<Step> = {}): Step => ({
  key: stepKey(act(statusId)),
  activityId: act(statusId),
  label: { deterministic: 'Approve refund', llm: null },
  team: '10301',
  support: { n: 2, N: 3 },
  evidenceKeys: ids('20001', '20002'),
  ...overrides,
});

const draft = (overrides: Partial<Draft> = {}): Draft => ({
  runId: 'run-1' as RunId,
  procedureId: 'proc-1' as ProcedureId,
  N: 3,
  steps: [step('1'), step('3')],
  edges: [{ from: stepKey(act('1')), to: stepKey(act('3')), cases: 2 }],
  branches: [],
  exceptions: [],
  ...overrides,
});

const codes = (vs: Violation[]): string[] => vs.map((v) => v.code);

describe('validateStep', () => {
  it('accepts a valid step', () => {
    expect(validateStep(step('1'), 3)).toEqual([]);
    expect(validateStep(step('1', { support: { n: 3, N: 3 }, evidenceKeys: ids('1', '2', '3') }), 3)).toEqual([]);
  });

  it('n > N is a violation', () => {
    const s = step('1', { support: { n: 4, N: 3 }, evidenceKeys: ids('1', '2', '3', '4') });
    expect(codes(validateStep(s, 3))).toEqual(['support-out-of-range']);
  });

  it('n = 0, negative or fractional n is a violation', () => {
    expect(codes(validateStep(step('1', { support: { n: 0, N: 3 }, evidenceKeys: [] }), 3))).toEqual(['support-out-of-range']);
    expect(codes(validateStep(step('1', { support: { n: -1, N: 3 } }), 3))).toContain('support-out-of-range');
    expect(codes(validateStep(step('1', { support: { n: 1.5, N: 3 } }), 3))).toContain('support-out-of-range');
  });

  it('support.N different from the run N is a violation', () => {
    expect(codes(validateStep(step('1', { support: { n: 2, N: 5 } }), 3))).toEqual(['support-total-mismatch']);
  });

  it('evidenceKeys.length !== n is a violation', () => {
    expect(validateStep(step('1', { evidenceKeys: ids('20001') }), 3)).toEqual([
      { code: 'evidence-count-mismatch', step: 'status:1', n: 2, evidence: 1 },
    ]);
  });

  it('duplicate evidence keys are a violation', () => {
    expect(codes(validateStep(step('1', { evidenceKeys: ids('20001', '20001') }), 3))).toEqual(['evidence-duplicate']);
  });

  it('an evidence key that is not an IssueId (an issue key, a name) is a violation', () => {
    expect(validateStep(step('1', { evidenceKeys: ids('20001', 'REF-12') }), 3)).toEqual([
      { code: 'evidence-invalid-id', step: 'status:1', issueId: 'REF-12' },
    ]);
  });

  it('an activity ID that is a status name is a violation', () => {
    const s = step('1', { activityId: 'In Progress' as ActivityId });
    expect(codes(validateStep(s, 3))).toEqual(['activity-invalid']);
  });

  it('a key not derived from the activity (for example from a label) is a violation', () => {
    const s = step('1', { key: 'Approve refund' as StepKey });
    expect(codes(validateStep(s, 3))).toEqual(['step-key-mismatch']);
  });

  it('caps label.llm at 80 and label.deterministic at 120 characters', () => {
    const atCap = step('1', { label: { llm: 'a'.repeat(80), deterministic: 'b'.repeat(120) } });
    expect(validateStep(atCap, 3)).toEqual([]);
    const over = step('1', { label: { llm: 'a'.repeat(81), deterministic: 'b'.repeat(121) } });
    expect(validateStep(over, 3)).toEqual([
      { code: 'label-too-long', step: 'status:1', label: 'llm', length: 81, max: 80 },
      { code: 'label-too-long', step: 'status:1', label: 'deterministic', length: 121, max: 120 },
    ]);
  });

  it('counts characters as code points, so 80 emoji fit the LLM cap', () => {
    expect(validateStep(step('1', { label: { llm: '✅'.repeat(80), deterministic: null } }), 3)).toEqual([]);
  });

  it('reports every violation rather than stopping at the first', () => {
    const s = step('1', { support: { n: 5, N: 3 }, evidenceKeys: ids('1', '1') });
    expect(codes(validateStep(s, 3))).toEqual(['support-out-of-range', 'evidence-duplicate', 'evidence-count-mismatch']);
  });
});

describe('validateDraft', () => {
  it('accepts a valid draft', () => {
    expect(validateDraft(draft())).toEqual([]);
  });

  it('duplicate step keys are a violation', () => {
    expect(codes(validateDraft(draft({ steps: [step('1'), step('1')], edges: [] })))).toEqual(['step-key-duplicate']);
  });

  it('an edge to an unknown step is a violation', () => {
    const edges = [{ from: stepKey(act('1')), to: stepKey(act('99')), cases: 1 }];
    expect(validateDraft(draft({ edges }))).toEqual([
      { code: 'edge-unknown-step', from: 'status:1', to: 'status:99', missing: 'status:99' },
    ]);
  });

  it('an edge count outside 1..N is a violation', () => {
    const edges = [{ from: stepKey(act('1')), to: stepKey(act('3')), cases: 4 }];
    expect(codes(validateDraft(draft({ edges })))).toEqual(['edge-count-out-of-range']);
  });

  it('includes step violations measured against the draft N', () => {
    const steps = [step('1', { support: { n: 2, N: 1 } })];
    expect(codes(validateDraft(draft({ N: 1, steps, edges: [] })))).toEqual(['support-out-of-range']);
  });

  it('N = 0 is a violation', () => {
    expect(codes(validateDraft(draft({ N: 0, steps: [], edges: [] })))).toEqual(['case-count-invalid']);
  });
});
