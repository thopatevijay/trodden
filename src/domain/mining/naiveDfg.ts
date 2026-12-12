/**
 * The walking skeleton's naive miner (M1-03): a directly-follows graph over the raw event order and
 * one step per activity seen in at least one case. No filtering, spine, rework or rules: M2-01's
 * `mine()` replaces it. Deterministic for the same input; the result passes `validateDraft`.
 */
import { stepKey, type Draft, type Edge, type Step } from '../draft';
import type { Case } from '../history';
import { compareIds, type ActivityId, type IssueId, type ProcedureId, type RunId } from '../ids';

export interface NaiveEdge {
  readonly from: ActivityId;
  readonly to: ActivityId;
  /** Distinct cases with this transition. */
  readonly cases: readonly IssueId[];
}

const text = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/** Edge → the distinct cases that contain it, sorted by `from`, then `to`. Self-transitions are skipped. */
export function directlyFollows(cases: readonly Case[]): NaiveEdge[] {
  const edges = new Map<string, { from: ActivityId; to: ActivityId; cases: Set<IssueId> }>();
  for (const c of cases) {
    for (let i = 0; i + 1 < c.events.length; i++) {
      const from = (c.events[i] as Case['events'][number]).activityId;
      const to = (c.events[i + 1] as Case['events'][number]).activityId;
      if (from === to) continue;
      const k = `${from} ${to}`;
      const e = edges.get(k) ?? { from, to, cases: new Set<IssueId>() };
      e.cases.add(c.issueId);
      edges.set(k, e);
    }
  }
  return [...edges.values()]
    .map((e) => ({ from: e.from, to: e.to, cases: [...e.cases].sort(compareIds) }))
    .sort((a, b) => text(a.from, b.from) || text(a.to, b.to));
}

function median(xs: readonly number[]): number {
  const s = [...xs].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 === 1 ? (s[mid] as number) : ((s[mid - 1] as number) + (s[mid] as number)) / 2;
}

/** One step per activity, ordered by the median position of its first occurrence, then activity ID. */
function naiveSteps(cases: readonly Case[]): Step[] {
  const firsts = new Map<ActivityId, { positions: number[]; issues: Set<IssueId> }>();
  for (const c of cases) {
    const seen = new Set<ActivityId>();
    c.events.forEach((e, i) => {
      if (seen.has(e.activityId)) return;
      seen.add(e.activityId);
      const slot = firsts.get(e.activityId) ?? { positions: [], issues: new Set<IssueId>() };
      slot.positions.push(i);
      slot.issues.add(c.issueId);
      firsts.set(e.activityId, slot);
    });
  }
  return [...firsts.entries()]
    .map(([activityId, s]) => ({ activityId, at: median(s.positions), issues: [...s.issues].sort(compareIds) }))
    .sort((a, b) => a.at - b.at || text(a.activityId, b.activityId))
    .map(({ activityId, issues }) => ({
      key: stepKey(activityId),
      activityId,
      label: { deterministic: null, llm: null },
      team: null,
      support: { n: issues.length, N: cases.length },
      evidenceKeys: issues,
    }));
}

/** The naive draft for a run: every activity a step, every transition an edge with its case count. */
export function naiveDraft(cases: readonly Case[], ids: { readonly runId: RunId; readonly procedureId: ProcedureId }): Draft {
  const sorted = [...cases].sort((a, b) => compareIds(a.issueId, b.issueId));
  const edges: Edge[] = directlyFollows(sorted).map((e) => ({ from: stepKey(e.from), to: stepKey(e.to), cases: e.cases.length }));
  return { runId: ids.runId, procedureId: ids.procedureId, N: sorted.length, steps: naiveSteps(sorted), edges, branches: [], exceptions: [] };
}
