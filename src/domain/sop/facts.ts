/**
 * Per-case facts for SOP counting (M3-01): each case's activity IDs and the values of the decision-rule
 * fields only. IDs and plain values, no text, no account IDs; built in the collect consumer and stored
 * in `run_result` with the run's other aggregates.
 */
import type { Case } from '../history';
import type { CaseFacts } from './count';

export function caseFacts(cases: readonly Case[], fieldIds: readonly string[]): CaseFacts[] {
  return cases.map((c) => {
    const attributes: Record<string, string | number> = {};
    for (const f of fieldIds) {
      const v = c.attributes[f as keyof typeof c.attributes];
      if (typeof v === 'string' || typeof v === 'number') attributes[f] = v;
    }
    return { issueId: c.issueId, activities: [...new Set(c.events.map((e) => e.activityId))].sort(), attributes };
  });
}
