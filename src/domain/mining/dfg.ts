/**
 * The directly-follows graph (ADR-0007) over first-pass traces. An edge's weight is the number of
 * distinct cases that contain it, never the number of occurrences.
 */
import { CaseGroups } from './evidence';
import { END, START, type CollapsedCase, type DfgEdge, type NodeId } from './types';

const SEP = ' ';

/** Edges sorted by `from`, then `to`, each with its sorted evidence. */
export function buildDfg(cases: readonly CollapsedCase[]): DfgEdge[] {
  const groups = new CaseGroups<string>();
  for (const c of cases) {
    const path: NodeId[] = [START, ...c.trace, END];
    for (let i = 0; i + 1 < path.length; i++) groups.add(`${path[i]}${SEP}${path[i + 1]}`, c.issueId);
  }
  return groups.entries().map(({ key, evidenceKeys }) => {
    const [from, to] = key.split(SEP) as [NodeId, NodeId];
    return { from, to, cases: evidenceKeys.length, evidenceKeys };
  });
}

export function edgeKey(from: NodeId, to: NodeId): string {
  return `${from}${SEP}${to}`;
}
