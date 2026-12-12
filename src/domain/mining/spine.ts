/**
 * The spine (ADR-0007): the most frequent variant that runs from start to end over kept edges.
 * Activities off the spine with kept in-edges become branch candidates for M2-02.
 */
import { stepKey } from '../draft';
import type { ActivityId, IssueId } from '../ids';
import { edgeKey } from './dfg';
import { compareText, mostCommon, sortIssueIds } from './evidence';
import { END, START, type BranchCandidate, type CollapsedCase, type DfgEdge, type DraftStep, type NodeId, type Variant } from './types';

/** The first variant (already sorted by count, then trace) whose every edge was kept. */
export function findSpine(variants: readonly Variant[], kept: readonly DfgEdge[]): Variant | null {
  const keptKeys = new Set(kept.map((e) => edgeKey(e.from, e.to)));
  const onKeptEdges = (v: Variant): boolean => {
    const path: NodeId[] = [START, ...v.trace, END];
    return path.every((node, i) => i === 0 || keptKeys.has(edgeKey(path[i - 1] as NodeId, node)));
  };
  return variants.find(onKeptEdges) ?? null;
}

/** The step for an activity: support over all cases that reached it, and its team field vote. */
export function draftStep(activityId: ActivityId, cases: readonly CollapsedCase[]): DraftStep {
  const evidence: IssueId[] = [];
  const teams: (string | null)[] = [];
  for (const c of cases) {
    if (!c.teams.has(activityId)) continue;
    evidence.push(c.issueId);
    teams.push(c.teams.get(activityId) ?? null);
  }
  const evidenceKeys = sortIssueIds(evidence);
  return {
    key: stepKey(activityId),
    activityId,
    team: mostCommon(teams),
    support: { n: evidenceKeys.length, N: cases.length },
    evidenceKeys,
  };
}

/** Off-spine activities with kept in-edges, sorted by activity ID. */
export function branchCandidates(
  spine: readonly ActivityId[],
  kept: readonly DfgEdge[],
  cases: readonly CollapsedCase[],
): BranchCandidate[] {
  const onSpine = new Set<NodeId>(spine);
  const inEdges = new Map<ActivityId, DfgEdge[]>();
  for (const e of kept) {
    if (e.to === END || onSpine.has(e.to)) continue;
    const to = e.to as ActivityId;
    inEdges.set(to, [...(inEdges.get(to) ?? []), e]);
  }
  return [...inEdges.entries()]
    .sort(([a], [b]) => compareText(a, b))
    .map(([activityId, edges]) => ({ step: draftStep(activityId, cases), inEdges: edges }));
}
