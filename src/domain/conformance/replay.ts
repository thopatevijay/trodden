/**
 * Conformance replay (ADR-0007, ADR-0027, ADR-0029): one case resolved after approval against the
 * approved version's graph. Every verdict and deviation comes from the case's event log and the
 * version; nothing is inferred. An activity the version never observed means the workflow changed
 * since the version (ADR-0024), which is not a deviation.
 */
import type { StepKey } from '../draft';
import type { Case } from '../history';
import type { ActivityId } from '../ids';
import { collapseCase } from '../mining/rework';
import { DEFAULT_FLIP_WINDOW_MS } from '../mining/types';
import type { VersionSteps } from '../procedure/version';
import { evaluate } from '../rules/condition';

export type Verdict = 'conforming' | 'deviating' | 'workflow_changed';
export type DeviationKind = 'skipped' | 'extra' | 'order' | 'wrong_branch';

export interface Deviation {
  readonly kind: DeviationKind;
  /** `<kind>:<stepKey>`, `extra:<activityId>`, `wrong_branch:<branchId>`: stable across cases and versions. */
  readonly key: string;
  /** The step (or, for `extra`, the activity) the deviation is about. */
  readonly ref: string;
}

export interface ReplayResult {
  readonly verdict: Verdict;
  /** Sorted by key; empty unless `deviating`. */
  readonly deviations: readonly Deviation[];
  /** Activities the version never observed, sorted; non-empty only for `workflow_changed`. */
  readonly unknownActivities: readonly ActivityId[];
}

/** A branch's ID is its step key: one branch per branch step (M2-02). */
export const deviationKey = (kind: DeviationKind, ref: string): string => `${kind}:${ref}`;

const compareText = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/** The activities a version knows: its graph's set, or (before M3-03) its kept and rejected steps. */
export function knownActivities(v: VersionSteps): ReadonlySet<string> {
  if (v.graph !== undefined) return new Set<string>(v.graph.activities);
  return new Set<string>([...v.steps.map((s) => s.activityId), ...v.rejected]);
}

/**
 * A rank per step: Kahn's topological order over the version's edges, ties and cycle members broken
 * by the steps' draft order. A step seen after a step of higher rank is out of order.
 */
export function stepRanks(v: VersionSteps): ReadonlyMap<StepKey, number> {
  const draftOrder = [...v.steps.map((s) => s.key), ...v.rejected];
  const index = new Map(draftOrder.map((k, i) => [k as string, i]));
  const edges = (v.graph?.edges ?? []).filter((e) => index.has(e.from) && index.has(e.to) && e.from !== e.to);
  const indegree = new Map(draftOrder.map((k) => [k as string, 0]));
  for (const e of edges) indegree.set(e.to, (indegree.get(e.to) ?? 0) + 1);
  const ranks = new Map<StepKey, number>();
  const byDraft = (a: StepKey, b: StepKey): number => (index.get(a) ?? 0) - (index.get(b) ?? 0);
  while (ranks.size < draftOrder.length) {
    const ready = draftOrder.filter((k) => !ranks.has(k) && indegree.get(k) === 0).sort(byDraft);
    // A cycle: release its earliest step in draft order.
    const next = ready[0] ?? draftOrder.filter((k) => !ranks.has(k)).sort(byDraft)[0];
    if (next === undefined) break;
    ranks.set(next, ranks.size);
    for (const e of edges) if (e.from === next && !ranks.has(e.to)) indegree.set(e.to, (indegree.get(e.to) ?? 0) - 1);
  }
  return ranks;
}

/** Deviations of a first-pass trace whose activities are all known to the version. */
function deviationsOf(trace: readonly ActivityId[], c: Case, v: VersionSteps): Deviation[] {
  const stepOf = new Map<string, StepKey>(v.steps.map((s) => [s.activityId, s.key]));
  const branchOf = new Map(v.branches.map((b) => [b.step as string, b]));
  const taken = new Set<string>(trace);
  const out = new Map<string, Deviation>();
  const add = (kind: DeviationKind, ref: string): void => void out.set(deviationKey(kind, ref), { kind, key: deviationKey(kind, ref), ref });
  for (const s of v.steps) {
    const branch = branchOf.get(s.key);
    if (branch?.kind === 'owner-decides') continue;
    const expected = branch === undefined || evaluate(branch.rule, c.attributes);
    if (expected && !taken.has(s.activityId)) add('skipped', s.key);
    if (!expected && taken.has(s.activityId)) add('wrong_branch', s.key);
  }
  for (const a of trace) if (!stepOf.has(a)) add('extra', a);
  const ranks = stepRanks(v);
  let highest = -1;
  for (const a of trace) {
    const key = stepOf.get(a);
    const rank = key === undefined ? undefined : ranks.get(key);
    if (key === undefined || rank === undefined) continue;
    if (rank < highest) add('order', key);
    highest = Math.max(highest, rank);
  }
  return [...out.values()].sort((x, y) => compareText(x.key, y.key));
}

/** Replays one case. Rework collapses exactly as in mining (ADR-0027) before anything is compared. */
export function replay(c: Case, v: VersionSteps, flipWindowMs: number = DEFAULT_FLIP_WINDOW_MS): ReplayResult {
  const known = knownActivities(v);
  const unknown = [...new Set(c.events.map((e) => e.activityId).filter((a) => !known.has(a)))].sort(compareText);
  if (unknown.length > 0) return { verdict: 'workflow_changed', deviations: [], unknownActivities: unknown };
  const deviations = deviationsOf(collapseCase(c, flipWindowMs).trace, c, v);
  return { verdict: deviations.length === 0 ? 'conforming' : 'deviating', deviations, unknownActivities: [] };
}
