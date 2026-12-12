/**
 * Draft invariants. A draft can come back from storage or from LLM-touched JSON, so these check at
 * runtime what the types promise, and return typed violations instead of throwing.
 */
import { LABEL_CAPS, stepKey, type Draft, type Step, type StepKey } from './draft';
import { parseActivityId, parseIssueId } from './ids';

export type Violation =
  | { readonly code: 'case-count-invalid'; readonly N: number }
  | { readonly code: 'support-out-of-range'; readonly step: StepKey; readonly n: number; readonly N: number }
  | { readonly code: 'support-total-mismatch'; readonly step: StepKey; readonly N: number; readonly draftN: number }
  | { readonly code: 'evidence-count-mismatch'; readonly step: StepKey; readonly n: number; readonly evidence: number }
  | { readonly code: 'evidence-duplicate'; readonly step: StepKey; readonly issueId: string }
  | { readonly code: 'evidence-invalid-id'; readonly step: StepKey; readonly issueId: string }
  | { readonly code: 'activity-invalid'; readonly step: StepKey; readonly activityId: string }
  | { readonly code: 'step-key-mismatch'; readonly step: StepKey; readonly expected: string }
  | { readonly code: 'label-too-long'; readonly step: StepKey; readonly label: 'llm' | 'deterministic'; readonly length: number; readonly max: number }
  | { readonly code: 'step-key-duplicate'; readonly step: StepKey }
  | { readonly code: 'edge-unknown-step'; readonly from: StepKey; readonly to: StepKey; readonly missing: StepKey }
  | { readonly code: 'edge-count-out-of-range'; readonly from: StepKey; readonly to: StepKey; readonly cases: number; readonly N: number };

const isCount = (x: number): boolean => Number.isInteger(x) && x >= 0;
/** Length in Unicode code points, so an emoji counts as one character. */
const charLength = (s: string): number => Array.from(s).length;

function evidenceViolations(step: Step): Violation[] {
  const out: Violation[] = [];
  const seen = new Set<string>();
  for (const id of step.evidenceKeys) {
    if (parseIssueId(id) === null) out.push({ code: 'evidence-invalid-id', step: step.key, issueId: String(id) });
    if (seen.has(id)) out.push({ code: 'evidence-duplicate', step: step.key, issueId: id });
    seen.add(id);
  }
  if (step.evidenceKeys.length !== step.support.n) {
    out.push({ code: 'evidence-count-mismatch', step: step.key, n: step.support.n, evidence: step.evidenceKeys.length });
  }
  return out;
}

function labelViolations(step: Step): Violation[] {
  const out: Violation[] = [];
  for (const which of ['llm', 'deterministic'] as const) {
    const text = step.label[which];
    const max = LABEL_CAPS[which];
    if (text !== null && charLength(text) > max) {
      out.push({ code: 'label-too-long', step: step.key, label: which, length: charLength(text), max });
    }
  }
  return out;
}

/** Violations of one step against a run of `N` cases; empty when the step is valid. */
export function validateStep(step: Step, N: number): Violation[] {
  const out: Violation[] = [];
  const { n } = step.support;
  if (!isCount(n) || n === 0 || n > N) out.push({ code: 'support-out-of-range', step: step.key, n, N });
  if (step.support.N !== N) out.push({ code: 'support-total-mismatch', step: step.key, N: step.support.N, draftN: N });
  if (parseActivityId(step.activityId) === null) {
    out.push({ code: 'activity-invalid', step: step.key, activityId: String(step.activityId) });
  } else if (step.key !== stepKey(step.activityId)) {
    out.push({ code: 'step-key-mismatch', step: step.key, expected: stepKey(step.activityId) });
  }
  return [...out, ...evidenceViolations(step), ...labelViolations(step)];
}

/** Violations of a whole draft: every step, unique step keys, and edges between known steps. */
export function validateDraft(draft: Draft): Violation[] {
  const out: Violation[] = [];
  if (!isCount(draft.N) || draft.N === 0) out.push({ code: 'case-count-invalid', N: draft.N });
  const keys = new Set<StepKey>();
  for (const step of draft.steps) {
    if (keys.has(step.key)) out.push({ code: 'step-key-duplicate', step: step.key });
    keys.add(step.key);
    out.push(...validateStep(step, draft.N));
  }
  for (const { from, to, cases } of draft.edges) {
    for (const end of [from, to]) {
      if (!keys.has(end)) out.push({ code: 'edge-unknown-step', from, to, missing: end });
    }
    if (!isCount(cases) || cases === 0 || cases > draft.N) {
      out.push({ code: 'edge-count-out-of-range', from, to, cases, N: draft.N });
    }
  }
  return out;
}
