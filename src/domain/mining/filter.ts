/**
 * Edge frequency filter (ADR-0007): drop an edge seen in fewer than max(2, θ × the source's
 * outgoing cases). Dropped edges are returned, never discarded silently.
 */
import type { IssueId } from '../ids';
import { MiningOptionsError, THETA_RANGE, type DfgEdge, type NodeId } from './types';

export interface FilteredGraph {
  readonly kept: DfgEdge[];
  readonly dropped: DfgEdge[];
}

export function assertTheta(theta: number): void {
  if (!(theta >= THETA_RANGE.min && theta <= THETA_RANGE.max)) throw new MiningOptionsError('theta', theta);
}

/** Distinct cases leaving each node. */
function outgoingCases(edges: readonly DfgEdge[]): Map<NodeId, number> {
  const sets = new Map<NodeId, Set<IssueId>>();
  for (const e of edges) {
    const set = sets.get(e.from) ?? new Set<IssueId>();
    for (const id of e.evidenceKeys) set.add(id);
    sets.set(e.from, set);
  }
  return new Map([...sets].map(([node, set]) => [node, set.size]));
}

/** Splits edges into kept and dropped, both in input order. Throws on θ outside 0.05–0.10. */
export function filterEdges(edges: readonly DfgEdge[], theta: number): FilteredGraph {
  assertTheta(theta);
  const out = outgoingCases(edges);
  const kept: DfgEdge[] = [];
  const dropped: DfgEdge[] = [];
  for (const e of edges) {
    const threshold = Math.max(2, theta * (out.get(e.from) ?? 0));
    (e.cases < threshold ? dropped : kept).push(e);
  }
  return { kept, dropped };
}
