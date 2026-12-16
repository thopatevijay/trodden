/**
 * The difference between two approved versions, by step key (ADR-0024: a renamed Jira status keeps
 * its key, so it is never a change here; the history screen shows renames from names read now).
 * Pure: the history screen and the approve dialog's "Changes from v{n}" use the same rows.
 */
import type { StepKey } from '../draft';
import type { BranchRule } from '../rules/decision-rules';
import { shownSupport, type LabelSource, type VersionStep, type VersionSteps } from './version';

export type DiffKind = 'added' | 'removed' | 'reworded' | 'rule' | 'support' | 'team' | 'reordered';

/** What a step looked like on one side of the diff; the name is resolved by the reader. */
export interface StepSide {
  readonly position: number;
  readonly label: string | null;
  readonly labelSource: LabelSource;
  readonly team: string | null;
  readonly support: { readonly n: number; readonly N: number };
  readonly rule: BranchRule | null;
}

export interface DiffRow {
  readonly kind: DiffKind;
  readonly key: StepKey;
  readonly before: StepSide | null;
  readonly after: StepSide | null;
}

/** Diff rows come in this order: by kind, then by the step's position in B (or A when removed). */
export const DIFF_ORDER: readonly DiffKind[] = ['added', 'removed', 'reworded', 'rule', 'support', 'team', 'reordered'];

const labelOf = (s: VersionStep): string | null => s.label.owner ?? s.label.llm;

/** One side of a row. A branch step's support is its branch count, as the step list shows it (`shownSupport`). */
function side(v: VersionSteps, s: VersionStep, position: number): StepSide {
  const rule = v.branches.find((b) => b.step === s.key) ?? null;
  return { position, label: labelOf(s), labelSource: s.label.source, team: s.team, support: shownSupport(s, rule), rule };
}

/** A branch rule's identity for comparison: kind, condition and its own support, not evidence keys. */
function ruleKey(b: BranchRule | null): string {
  if (b === null) return 'none';
  return b.kind === 'rule' ? JSON.stringify(['rule', b.rule]) : JSON.stringify(['owner-decides']);
}

/** Steps present in both, whose order relative to the other common steps changed. */
function reordered(a: readonly StepKey[], b: readonly StepKey[]): Set<StepKey> {
  const common = new Set(a.filter((k) => b.includes(k)));
  const ao = a.filter((k) => common.has(k));
  const bo = b.filter((k) => common.has(k));
  return new Set(bo.filter((k, i) => ao[i] !== k));
}

export function diff(vA: VersionSteps, vB: VersionSteps): DiffRow[] {
  const aKeys = vA.steps.map((s) => s.key);
  const bKeys = vB.steps.map((s) => s.key);
  const moved = reordered(aKeys, bKeys);
  const rows: DiffRow[] = [];
  const push = (row: DiffRow): void => {
    rows.splice(rows.length, 0, row);
  };
  vB.steps.forEach((sb, ib) => {
    const ia = aKeys.indexOf(sb.key);
    const after = side(vB, sb, ib + 1);
    const sa = vA.steps[ia];
    if (sa === undefined) return push({ kind: 'added', key: sb.key, before: null, after });
    const before = side(vA, sa, ia + 1);
    if (before.label !== after.label) push({ kind: 'reworded', key: sb.key, before, after });
    const ruleChanged = ruleKey(before.rule) !== ruleKey(after.rule);
    if (ruleChanged) push({ kind: 'rule', key: sb.key, before, after });
    // A changed rule's row already shows both counts, so its new branch count is not a second row.
    if (!ruleChanged && (before.support.n !== after.support.n || before.support.N !== after.support.N)) push({ kind: 'support', key: sb.key, before, after });
    if (before.team !== after.team) push({ kind: 'team', key: sb.key, before, after });
    if (moved.has(sb.key)) push({ kind: 'reordered', key: sb.key, before, after });
    return undefined;
  });
  vA.steps.forEach((sa, ia) => {
    if (!bKeys.includes(sa.key)) push({ kind: 'removed', key: sa.key, before: side(vA, sa, ia + 1), after: null });
  });
  const pos = (r: DiffRow): number => (r.after ?? r.before)?.position ?? 0;
  return rows.sort((x, y) => DIFF_ORDER.indexOf(x.kind) - DIFF_ORDER.indexOf(y.kind) || pos(x) - pos(y));
}
