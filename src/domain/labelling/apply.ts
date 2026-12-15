/**
 * Applies validated wording to a draft (ADR-0008). Only `label` fields change: steps, keys, edges,
 * branches, counts and evidence stay exactly as mined. Merges are never applied to the structure:
 * they become proposals whose support the domain computes (the union of the members' evidence), for
 * the owner to confirm.
 */
import type { Draft, Step, StepKey, Support } from '../draft';
import type { IssueId } from '../ids';
import type { LabelOutput, ValidMerge } from './schema';

export type LabelSource = 'llm' | 'deterministic';

/** What a screen needs per step: the deterministic label always, the LLM label beside it when there is one. */
export interface StepLabelView {
  readonly stepKey: StepKey;
  readonly deterministicLabel: string;
  readonly llmLabel?: string;
  readonly labelSource: LabelSource;
}

export interface MergeProposal extends ValidMerge {
  /** The merged step's support: distinct cases in any member. Never written to the draft. */
  readonly support: Support;
}

/** The draft with accepted LLM labels and the deterministic names filled in; nothing else changes. */
export function applyLabels(draft: Draft, out: Pick<LabelOutput, 'labels'>, nameOf: (activityId: string) => string): Draft {
  const llm = new Map<string, string>(out.labels.map((l) => [l.stepKey, l.label]));
  const steps: Step[] = draft.steps.map((s) => ({ ...s, label: { deterministic: nameOf(s.activityId), llm: llm.get(s.key) ?? null } }));
  return { ...draft, steps };
}

/**
 * The draft with the run's stored LLM wording (`run_label`, by step key) laid over `label.llm`; a key
 * with no wording keeps the draft's. Only labels change: steps, keys, branches and counts stay as mined.
 */
export function withLlmWording(draft: Draft, wording: ReadonlyMap<string, string>): Draft {
  if (wording.size === 0) return draft;
  return { ...draft, steps: draft.steps.map((s) => ({ ...s, label: { ...s.label, llm: wording.get(s.key) ?? s.label.llm } })) };
}

export function labelViews(draft: Draft): StepLabelView[] {
  return draft.steps.map((s) => {
    const deterministicLabel = s.label.deterministic ?? s.activityId;
    return s.label.llm === null ? { stepKey: s.key, deterministicLabel, labelSource: 'deterministic' } : { stepKey: s.key, deterministicLabel, llmLabel: s.label.llm, labelSource: 'llm' };
  });
}

export function mergeProposals(draft: Draft, merges: readonly ValidMerge[]): MergeProposal[] {
  const evidence = new Map<string, readonly IssueId[]>(draft.steps.map((s) => [s.key, s.evidenceKeys]));
  return merges.map((m) => {
    const union = new Set<IssueId>([m.keep, ...m.drop].flatMap((k) => evidence.get(k) ?? []));
    return { keep: m.keep, drop: m.drop, support: { n: union.size, N: draft.N } };
  });
}
