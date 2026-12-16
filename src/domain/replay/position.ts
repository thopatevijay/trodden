/**
 * Replay position (M2-12): where one work item stands against an approved version. Pure, and shared:
 * the issue panel (M2-12), M2-11's `check-case` and M3-03's conformance replay import it; never fork
 * it. Steps are keyed by activity ID (ADR-0024): a status the version doesn't contain is reported as
 * `unknownActivity` ("workflow changed since vN"), never as drift and never with skipped steps.
 */
import type { StepKey } from '../draft';
import type { Event } from '../history';
import type { ActivityId } from '../ids';
import { START } from '../mining/types';
import type { VersionSteps } from '../procedure/version';
import { evaluate, type Attributes } from '../rules/condition';
import type { BranchRule } from '../rules/decision-rules';

export interface Position {
  /** Applicable steps before the current one that the item went through, in process order. */
  readonly completed: readonly StepKey[];
  /** The step the item is in now; absent before any event, or when the status is unknown. */
  readonly current?: StepKey;
  /** Applicable steps before the current one that the item has not gone through ("not done yet"). */
  readonly skipped: readonly StepKey[];
  /** The steps that apply to this item, in process order: "step x of y" counts over these. */
  readonly applicable: readonly StepKey[];
  /** The item's current activity when the version doesn't contain it. */
  readonly unknownActivity?: ActivityId;
}

/**
 * The version's steps in process order. A version lists the spine first and the branch steps after
 * it (M2-08); each branch step is placed right after the latest of its decision points (after other
 * branch steps already placed there), so "Finance approval" sits between "Check" and "Legal check".
 * A branch step whose decision points never resolve keeps its place at the end.
 */
export function orderedSteps(version: VersionSteps): StepKey[] {
  const branchOf = new Map<string, BranchRule>(version.branches.map((b) => [b.step, b]));
  const order: StepKey[] = version.steps.filter((s) => !branchOf.has(s.key)).map((s) => s.key);
  const anchorOf = new Map<StepKey, number>();
  let pending = version.steps.filter((s) => branchOf.has(s.key)).map((s) => s.key);
  for (let progress = true; progress && pending.length > 0; ) {
    progress = false;
    for (const key of [...pending]) {
      const points = (branchOf.get(key)?.decisionPoints ?? []).map(String);
      const known = points.filter((p) => p !== START);
      if (known.some((p) => !order.includes(p as StepKey))) continue;
      const anchor = Math.max(-1, ...known.map((p) => order.indexOf(p as StepKey)));
      let at = anchor + 1;
      while (at < order.length && anchorOf.get(order[at] as StepKey) === anchor) at++;
      order.splice(at, 0, key);
      anchorOf.set(key, anchor);
      pending = pending.filter((k) => k !== key);
      progress = true;
    }
  }
  return [...order, ...pending];
}

/** A rule step applies when its rule holds; an owner-decides step only once taken; any visited step applies. */
function applies(branch: BranchRule | undefined, visited: boolean, attributes: Attributes): boolean {
  if (branch === undefined || visited) return true;
  return branch.kind === 'rule' && evaluate(branch.rule, attributes);
}

/**
 * The item's position. `caseEvents` are its events in any order (sorted here by `seq`, then `at`);
 * `attributes` are its field values keyed by field ID, for the version's rules (M2-02 `evaluate`).
 */
export function position(version: VersionSteps, caseEvents: readonly Event[], attributes: Attributes = {}): Position {
  const events = [...caseEvents].sort((a, b) => a.seq - b.seq || a.at - b.at);
  const keyOf = new Map<string, StepKey>(version.steps.map((s) => [s.activityId, s.key]));
  const visited = new Set<StepKey>(events.flatMap((e) => (keyOf.has(e.activityId) ? [keyOf.get(e.activityId) as StepKey] : [])));
  const branchOf = new Map<string, BranchRule>(version.branches.map((b) => [b.step, b]));
  const applicable = orderedSteps(version).filter((k) => applies(branchOf.get(k), visited.has(k), attributes));
  const last = events.at(-1);
  if (last === undefined) return { completed: [], skipped: [], applicable };
  const current = keyOf.get(last.activityId);
  if (current === undefined) {
    return { completed: applicable.filter((k) => visited.has(k)), skipped: [], applicable, unknownActivity: last.activityId };
  }
  const before = applicable.slice(0, applicable.indexOf(current));
  return { completed: before.filter((k) => visited.has(k)), current, skipped: before.filter((k) => !visited.has(k)), applicable };
}

/** One option of an owner-decides split: the step, and the cases that went straight to it from the split. */
export interface SplitOption {
  readonly key: StepKey;
  /** Distinct cases with the direct transition split → this step (the version graph's edge), or null without counts. */
  readonly taken: number | null;
}

export interface Split {
  /** The decision point: the item's current step. */
  readonly at: StepKey;
  /** Cases of the run that reached the decision point (its support n). */
  readonly reached: number;
  /** The untaken owner-decides step(s), then the step the item would otherwise go to next. */
  readonly options: readonly SplitOption[];
  /**
   * The other steps cases went to straight from the decision point (edges with cases > 0), in process
   * order, so options that don't add up to `reached` are explained from the event log ("11 others went
   * to Finance approval"), never by subtraction. Empty without counts.
   */
  readonly others: readonly { readonly key: StepKey; readonly taken: number }[];
}

/**
 * The owner-decides split the item faces next, if any: untaken owner-decides steps whose decision
 * point is the current step and which sit, in process order (`orderedSteps`), between the current
 * step and the next applicable step, plus that next applicable step. An owner-decides step placed
 * after the next applicable step is not an alternative to it (M3-GATE: a v2 with "Finance approval"
 * by rule then "Legal review" by the owner, both decided at Check, must not offer Finance approval
 * as an owner's option). Each option is counted "taken of reached" from the event log (the version
 * graph's edge counts); nothing is derived by subtraction.
 */
export function splitOptions(version: VersionSteps, pos: Position): Split | null {
  const at = pos.current;
  if (at === undefined) return null;
  const after = pos.applicable[pos.applicable.indexOf(at) + 1];
  const order = orderedSteps(version);
  const [from, to] = [order.indexOf(at), after === undefined ? order.length : order.indexOf(after)];
  const between = (k: StepKey): boolean => order.indexOf(k) > from && order.indexOf(k) < to;
  const open = version.branches.filter((b) => b.kind === 'owner-decides' && b.decisionPoints.map(String).includes(at) && !pos.applicable.includes(b.step) && between(b.step)).map((b) => b.step);
  if (open.length === 0) return null;
  const keys = after === undefined ? open : [...open, after];
  const edges = version.graph?.edges ?? [];
  const counted = edges.some((e) => e.cases !== undefined);
  const edgeCases = (to: StepKey): number | null => (counted ? (edges.find((e) => e.from === at && e.to === to)?.cases ?? 0) : null);
  const reached = version.steps.find((s) => s.key === at)?.support.n ?? 0;
  const others = order.filter((k) => k !== at && !keys.includes(k)).flatMap((key) => {
    const taken = edges.find((e) => e.from === at && e.to === key)?.cases ?? 0;
    return taken > 0 ? [{ key, taken }] : [];
  });
  return { at, reached, options: keys.map((key) => ({ key, taken: edgeCases(key) })), others };
}

