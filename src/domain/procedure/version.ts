/**
 * The immutable steps of an approved version (ADR-0004, ADR-0013). Built only from a run's draft plus
 * the owner's review edits: every step, branch, count and evidence key comes from the run (ADR-0008);
 * an edit can only reword a step or leave it out. Names are never stored (ADR-0024): a version keeps
 * IDs, the owner's wording and the LLM's wording; the Jira name is resolved when read.
 */
import type { Draft, StepKey } from '../draft';
import type { ActivityId, IssueId, RunId } from '../ids';
import type { BranchRule } from '../rules/decision-rules';
import type { AcceptedActivity } from './accepted';

/** ADR-0012: owner wording is capped, single-line plain text. */
export const OWNER_LABEL_MAX = 80;
export const VERSION_SCHEMA = 1;

export type LabelSource = 'owner' | 'llm' | 'deterministic';

export interface VersionStep {
  readonly key: StepKey;
  readonly activityId: ActivityId;
  /** The owner's wording, else the LLM's, else null (the Jira name, resolved when read). */
  readonly label: { readonly owner: string | null; readonly llm: string | null; readonly source: LabelSource };
  readonly team: string | null;
  readonly support: { readonly n: number; readonly N: number };
  readonly evidenceKeys: readonly IssueId[];
}

/**
 * The support a reader is shown for a step: a branch step's own branch count (a rule's leaf support, or
 * how many of the cases that reached an owner decision took it), else the step's support. The step
 * list (`orderSteps`) and the version diff both use it, so the two never disagree (BL-01 7736934124).
 */
export function shownSupport(step: VersionStep, branch: BranchRule | null): { readonly n: number; readonly N: number } {
  if (branch === null) return step.support;
  return branch.kind === 'rule' ? branch.support : { n: branch.taken, N: branch.of };
}

/** `version.steps_json`, schema 1. */
/**
 * What conformance replays against (M3-03, ADR-0029): the run's directly-follows edges between draft
 * steps (rejected ones included, so order survives an excluded step) and every activity the run
 * observed, the filtered ones included. An activity outside this set means the workflow changed.
 */
export interface VersionGraph {
  readonly activities: readonly ActivityId[];
  /**
   * `cases`: distinct cases with this direct transition, from the event log (the draft's DFG edge).
   * It gives each option of an owner-decides split its own "taken of reached" count (M2-12
   * `splitOptions`). Absent on versions approved before M2-12, which then show no per-option count.
   */
  readonly edges: readonly { readonly from: StepKey; readonly to: StepKey; readonly cases?: number }[];
}

export interface VersionSteps {
  readonly schema: typeof VERSION_SCHEMA;
  readonly runId: RunId;
  /** Cases the run was found from (`version.from_cases`). */
  readonly N: number;
  /** Spine then branch steps, in the draft's order, without the rejected ones. */
  readonly steps: readonly VersionStep[];
  /** The draft's rules for the kept branch steps, unchanged. */
  readonly branches: readonly BranchRule[];
  /** Steps the owner left out of this version, in draft order. */
  readonly rejected: readonly StepKey[];
  /** Absent on versions approved before M3-03; replay then falls back to the steps (ADR-0029). */
  readonly graph?: VersionGraph;
  /**
   * Owner-accepted comment activities, each after its anchor step (ADR-0032). Never counted steps.
   * Written only when non-empty; absent on every version approved before ADR-0032.
   */
  readonly accepted?: readonly AcceptedActivity[];
}

/** The owner's review edits, sent with approve (no draft-edit table, M2-08). */
export interface ReviewEdits {
  readonly wording: Readonly<Record<string, string>>;
  readonly rejected: readonly string[];
}

export type EditError = 'bad_edits' | 'unknown_step' | 'label_empty' | 'label_too_long' | 'label_not_plain' | 'nothing_to_approve';

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
/** Newlines, tabs and other control or line-separator characters: the label is one line of plain text. */
function hasControl(s: string): boolean {
  for (const ch of s) {
    const c = ch.codePointAt(0) ?? 0;
    if (c < 0x20 || (c >= 0x7f && c <= 0x9f) || c === 0x2028 || c === 0x2029) return true;
  }
  return false;
}

/** Checks one owner label: trimmed, non-empty, ≤ 80 characters, one line, no control characters. */
export function checkLabel(raw: unknown): { ok: true; label: string } | { ok: false; error: EditError } {
  if (typeof raw !== 'string') return { ok: false, error: 'bad_edits' };
  if (hasControl(raw)) return { ok: false, error: 'label_not_plain' };
  const label = raw.trim();
  if (label === '') return { ok: false, error: 'label_empty' };
  if ([...label].length > OWNER_LABEL_MAX) return { ok: false, error: 'label_too_long' };
  return { ok: true, label };
}

/** Validates untrusted edits against the run's step keys; unknown keys are rejected, never ignored. */
export function parseEdits(raw: unknown, stepKeys: readonly string[]): { ok: true; edits: ReviewEdits } | { ok: false; error: EditError } {
  if (raw === undefined || raw === null) return { ok: true, edits: { wording: {}, rejected: [] } };
  if (!isRecord(raw)) return { ok: false, error: 'bad_edits' };
  const wordingRaw = raw.wording ?? {};
  const rejectedRaw = raw.rejected ?? [];
  if (!isRecord(wordingRaw) || !Array.isArray(rejectedRaw) || rejectedRaw.length > stepKeys.length) return { ok: false, error: 'bad_edits' };
  const known = new Set(stepKeys);
  const wording: Record<string, string> = {};
  for (const [key, value] of Object.entries(wordingRaw)) {
    if (!known.has(key)) return { ok: false, error: 'unknown_step' };
    const checked = checkLabel(value);
    if (!checked.ok) return checked;
    wording[key] = checked.label;
  }
  const rejected: string[] = [];
  for (const key of rejectedRaw) {
    if (typeof key !== 'string') return { ok: false, error: 'bad_edits' };
    if (!known.has(key)) return { ok: false, error: 'unknown_step' };
    if (!rejected.includes(key)) rejected.splice(rejected.length, 0, key);
  }
  return { ok: true, edits: { wording, rejected } };
}

/** The replay graph: draft edges as they are, and the draft's activities plus every other one the run observed, sorted. */
export function versionGraph(draft: Draft, observed: readonly ActivityId[]): VersionGraph {
  const activities = [...new Set<string>([...draft.steps.map((s) => s.activityId), ...observed])].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0)) as ActivityId[];
  return { activities, edges: draft.edges.map((e) => ({ from: e.from, to: e.to, cases: e.cases })) };
}

/** ADR-0032: only activities anchored on a kept step are carried; none → no field (the old shape). */
function carried(accepted: readonly AcceptedActivity[], steps: readonly VersionStep[]): { accepted?: readonly AcceptedActivity[] } {
  const kept = new Set<string>(steps.map((s) => s.key));
  const list = accepted.filter((a) => kept.has(a.afterStepKey));
  return list.length === 0 ? {} : { accepted: list };
}

/**
 * The version's steps from the run's draft and the owner's edits. Counts are copied, never edited.
 * `observed` is every activity the run saw (its variants and filtered edges), for the replay graph.
 */
export function buildVersionSteps(
  draft: Draft,
  edits: ReviewEdits,
  observed: readonly ActivityId[] = [],
  accepted: readonly AcceptedActivity[] = [],
): { ok: true; steps: VersionSteps } | { ok: false; error: EditError } {
  const rejected = new Set(edits.rejected);
  const kept = draft.steps.filter((s) => !rejected.has(s.key));
  if (kept.length === 0) return { ok: false, error: 'nothing_to_approve' };
  const steps: VersionStep[] = kept.map((s) => {
    const owner = edits.wording[s.key] ?? null;
    const source: LabelSource = owner !== null ? 'owner' : s.label.llm !== null ? 'llm' : 'deterministic';
    return { key: s.key, activityId: s.activityId, label: { owner, llm: s.label.llm, source }, team: s.team, support: { n: s.support.n, N: s.support.N }, evidenceKeys: [...s.evidenceKeys] };
  });
  return {
    ok: true,
    steps: {
      schema: VERSION_SCHEMA,
      runId: draft.runId,
      N: draft.N,
      steps,
      branches: draft.branches.filter((b) => !rejected.has(b.step)),
      rejected: draft.steps.filter((s) => rejected.has(s.key)).map((s) => s.key),
      graph: versionGraph(draft, observed),
      ...carried(accepted, steps),
    },
  };
}
