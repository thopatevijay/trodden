/**
 * The approved view's model (M4-09): pure functions from the stored version `procedure.get` serves to
 * the step rows the page renders. Steps, order, labels, branches and counts are the version's, in the
 * order agents follow (the renderer's `orderSteps`, shared with `skill.md`, MCP and the issue panel);
 * nothing here re-derives them. Branch steps sit under the spine step before them, unnumbered, as in
 * the draft view. Labels are untrusted text, rendered only as React text (ADR-0012).
 */
import { t } from '../../i18n/t';
import { badge, pathWeight, teamText, type BranchVM, type StepVM } from './model';
import type { VersionPage, VersionPageStep } from './procedureTypes';

/** The wording pair for StepLabel: the owner's or the LLM's wording, with the Jira name beside it. */
const wording = (s: VersionPageStep) => ({ owner: s.source === 'owner' ? s.label : null, llm: s.source === 'llm' ? s.label : null });

function branchVM(s: VersionPageStep): BranchVM {
  const w = wording(s);
  const id = `branch:${s.key}`;
  const common = { id, summary: '', stepKey: s.key, stepName: s.jiraName, stepLlm: w.llm, stepOwner: w.owner, stepTeam: teamText(s.team), counter: null, source: null, otherwise: null };
  if (s.condition === null) {
    return { ...common, kind: 'owner-decides', heading: t('path.branch.ownerDecides'), body: t('path.branch.ownerDecidesBody'), badge: badge(s.n, s.N, { ruleId: id }, 'evidence.title') };
  }
  return { ...common, kind: 'rule', heading: t('path.branch.when', { condition: s.condition }), body: null, badge: badge(s.n, s.N, { ruleId: id }, 'evidence.titleBranch') };
}

function spineVM(s: VersionPageStep, number: number): StepVM {
  const w = wording(s);
  return { key: s.key, number, name: s.jiraName, llm: w.llm, owner: w.owner, team: teamText(s.team), rework: null, weight: pathWeight(s.n, s.N), badge: badge(s.n, s.N, { stepKey: s.key }, 'evidence.title'), splits: [] };
}

/** The version's rows: each spine step with the branch steps that follow it before the next spine step. */
export function versionRows(v: VersionPage): StepVM[] {
  const rows: StepVM[] = [];
  const leading: BranchVM[] = [];
  for (const s of v.steps) {
    if (s.spine !== null) {
      rows.push(spineVM(s, s.spine));
      continue;
    }
    const last = rows.at(-1);
    if (last === undefined) leading.push(branchVM(s));
    else rows[rows.length - 1] = { ...last, splits: [...last.splits, branchVM(s)] };
  }
  // A branch step placed before every spine step (none today: the renderer places it after its decision step) stays visible.
  const [first, ...rest] = rows;
  return first === undefined || leading.length === 0 ? rows : [{ ...first, splits: [...leading, ...first.splits] }, ...rest];
}

/** Step key → the label the step shows (owner, else LLM wording, else the Jira name): accepted anchors and suggestions. */
export const versionLabels = (v: VersionPage): Map<string, string> => new Map(v.steps.map((s) => [s.key, s.label] as const));

/** The steps in display order as "label" strings: what the parity checks compare with `skill.md`. */
export const versionOrder = (rows: readonly StepVM[]): string[] =>
  rows.flatMap((r) => [r.owner ?? r.llm ?? r.name, ...r.splits.map((b) => b.stepOwner ?? b.stepLlm ?? b.stepName)]);
