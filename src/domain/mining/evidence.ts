/** Shared helpers for counting distinct cases deterministically. */
import { compareIds, type IssueId } from '../ids';

/** Groups issue IDs under string keys; each key counts distinct cases. */
export class CaseGroups<K extends string> {
  private readonly groups = new Map<K, Set<IssueId>>();

  add(key: K, issueId: IssueId): void {
    const set = this.groups.get(key) ?? new Set<IssueId>();
    set.add(issueId);
    this.groups.set(key, set);
  }

  /** Each key with its sorted evidence, keys in plain text order. */
  entries(): { key: K; evidenceKeys: IssueId[] }[] {
    return [...this.groups.entries()]
      .sort(([a], [b]) => compareText(a, b))
      .map(([key, set]) => ({ key, evidenceKeys: sortIssueIds(set) }));
  }
}

export function sortIssueIds(ids: Iterable<IssueId>): IssueId[] {
  return [...ids].sort(compareIds);
}

export function compareText(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/** Element-wise text order, then shorter first. */
export function compareTraces(a: readonly string[], b: readonly string[]): number {
  for (let i = 0; i < Math.min(a.length, b.length); i++) {
    const c = compareText(a[i] as string, b[i] as string);
    if (c !== 0) return c;
  }
  return a.length - b.length;
}

/** Most common non-null value; ties break alphabetically; `null` when there is none. */
export function mostCommon(values: Iterable<string | null>): string | null {
  const counts = new Map<string, number>();
  for (const v of values) if (v !== null) counts.set(v, (counts.get(v) ?? 0) + 1);
  let best: [string, number] | null = null;
  for (const [v, n] of counts) {
    if (best === null || n > best[1] || (n === best[1] && compareText(v, best[0]) < 0)) best = [v, n];
  }
  return best === null ? null : best[0];
}
