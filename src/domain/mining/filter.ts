/**
 * Edge frequency filter (ADR-0007): drop an edge seen in fewer than max(2, θ × the source's
 * outgoing cases), then any edge whose source is no longer reachable from start over kept edges
 * (ADR-0007 amendment). Dropped edges are returned, never discarded silently.
 */
import type { IssueId } from '../ids';
import { MiningOptionsError, START, THETA_RANGE, type DfgEdge, type NodeId } from './types';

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

/** Nodes reachable from start over the given edges. */
function reachableFromStart(edges: readonly DfgEdge[]): Set<NodeId> {
  const next = new Map<NodeId, NodeId[]>();
  for (const e of edges) next.set(e.from, [...(next.get(e.from) ?? []), e.to]);
  const seen = new Set<NodeId>([START]);
  const queue: NodeId[] = [START];
  for (let node = queue.shift(); node !== undefined; node = queue.shift()) {
    for (const to of next.get(node) ?? []) {
      if (!seen.has(to)) {
        seen.add(to);
        queue.push(to);
      }
    }
  }
  return seen;
}

/** Splits edges into kept and dropped, both in input order. Throws on θ outside 0.05–0.10. */
export function filterEdges(edges: readonly DfgEdge[], theta: number): FilteredGraph {
  assertTheta(theta);
  const out = outgoingCases(edges);
  const frequent = new Set(edges.filter((e) => e.cases >= Math.max(2, theta * (out.get(e.from) ?? 0))));
  const reachable = reachableFromStart([...frequent]);
  const kept: DfgEdge[] = [];
  const dropped: DfgEdge[] = [];
  for (const e of edges) (frequent.has(e) && reachable.has(e.from) ? kept : dropped).push(e);
  return { kept, dropped };
}
