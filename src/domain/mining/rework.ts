/**
 * Rework collapse (ADR-0027), run before the directly-follows graph: quick flips merge, reopens
 * become rework loops on the earlier step, and the trace keeps the first pass.
 */
import type { Case, Event } from '../history';
import type { ActivityId } from '../ids';
import { CaseGroups, compareText } from './evidence';
import type { CollapsedCase, ReworkLoop } from './types';

/** Events in time order, whatever order the case holds them in. */
function ordered(events: readonly Event[]): Event[] {
  return [...events].sort((a, b) => a.at - b.at || a.seq - b.seq || compareText(a.activityId, b.activityId));
}

/** Drops repeats of the same activity, and merges A→B→A into A when B lasted ≤ `windowMs`. */
export function mergeQuickFlips(events: readonly Event[], windowMs: number): Event[] {
  const kept: Event[] = [];
  for (const e of ordered(events)) {
    const top = kept[kept.length - 1];
    if (top !== undefined && top.activityId === e.activityId) continue;
    const middle = top;
    const before = kept[kept.length - 2];
    if (middle !== undefined && before !== undefined && before.activityId === e.activityId && e.at - middle.at <= windowMs) {
      kept.pop();
      continue;
    }
    kept.push(e);
  }
  return kept;
}

/** The first-pass trace of a case, with its rework loops. */
export function collapseCase(c: Case, windowMs: number): CollapsedCase {
  const position = new Map<ActivityId, number>();
  const trace: ActivityId[] = [];
  const teams = new Map<ActivityId, string | null>();
  const loops: { from: ActivityId; to: ActivityId }[] = [];
  const loopSeen = new Set<string>();
  let current: ActivityId | null = null;
  for (const e of mergeQuickFlips(c.events, windowMs)) {
    const seen = position.get(e.activityId);
    if (seen === undefined) {
      position.set(e.activityId, trace.length);
      trace.push(e.activityId);
      teams.set(e.activityId, e.team);
    } else if (current !== null && seen < (position.get(current) ?? -1)) {
      const key = `${current}>${e.activityId}`;
      if (!loopSeen.has(key)) loops.push({ from: current, to: e.activityId });
      loopSeen.add(key);
    }
    current = e.activityId;
  }
  return { issueId: c.issueId, trace, teams, loops };
}

/** Rework loops across cases, counted in distinct cases, sorted by `to` then `from`. */
export function reworkLoops(cases: readonly CollapsedCase[]): ReworkLoop[] {
  const groups = new CaseGroups<string>();
  for (const c of cases) for (const l of c.loops) groups.add(`${l.to} ${l.from}`, c.issueId);
  return groups.entries().map(({ key, evidenceKeys }) => {
    const [to, from] = key.split(' ') as [ActivityId, ActivityId];
    return { from, to, cases: evidenceKeys.length, evidenceKeys };
  });
}
