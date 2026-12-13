/**
 * Payloads of `draft.get` and `draft.evidence` (src/handlers/resolvers/draft.ts). The view-model
 * fixtures in `./fixtures` are that resolver's real output, so a shape drift fails the UI tests.
 */
import type { RunState } from '../../api';

export interface StepRow {
  key: string;
  activityId: string;
  /** The Jira status name, resolved now; untrusted text. */
  name: string;
  /** Suggested wording; untrusted text, shown beside `name`. */
  llm: string | null;
  team: string | null;
  n: number;
  N: number;
  rework: number;
  branch: boolean;
}

export type ConditionOp = 'gt' | 'gte' | 'lt' | 'lte' | 'eq' | 'in';
export interface ConditionRow {
  fieldId: string;
  field: string;
  op: ConditionOp;
  value: number | string | readonly string[];
  currency: string | null;
}

interface BranchBase {
  id: string;
  step: string;
  stepName: string;
  from: readonly string[];
  otherwise: { id: string; n: number; N: number };
}
export type BranchRow =
  | (BranchBase & { kind: 'rule'; conditions: readonly ConditionRow[]; plain: string; n: number; N: number; counterExamples: number })
  | (BranchBase & { kind: 'owner-decides'; taken: number; of: number });

export interface ReworkRow {
  id: string;
  from: string;
  fromName: string;
  to: string;
  toName: string;
  cases: number;
  N: number;
}

export interface OutlierRow {
  id: string;
  steps: readonly string[];
  cases: number;
  N: number;
}

export type DraftResult =
  | { kind: 'draft'; N: number; steps: readonly StepRow[]; branches: readonly BranchRow[]; rework: readonly ReworkRow[]; outliers: readonly OutlierRow[] }
  | { kind: 'not-enough-signal'; cases: number; activities: number; needCases: number; needActivities: number }
  | { kind: 'no-dominant-path'; N: number; variants: number; outliers: number };

export interface LabelInfo {
  source: 'llm' | 'deterministic';
  fallback: 'unavailable' | 'cap' | 'paused' | null;
}

export interface DraftGet {
  runId: string;
  state: RunState;
  casesN: number | null;
  errorCode: string | null;
  isSample: boolean;
  range: { from: number; to: number } | null;
  label: LabelInfo | null;
  result: DraftResult | null;
}

export interface IssueRef {
  id: string;
  key: string;
  summary: string;
}
export interface EvidencePage {
  total: number;
  items: readonly IssueRef[];
  hidden: number;
  deleted: number;
}
export interface Evidence extends EvidencePage {
  n: number;
  N: number;
  page: number;
  pages: number;
  counter: { matchedSkipped: EvidencePage; tookUnmatched: EvidencePage } | null;
}

/** What an evidence popover asks for: a step, or a branch / exception / outlier by its ID. */
export type EvidenceTarget = { stepKey: string } | { ruleId: string };
