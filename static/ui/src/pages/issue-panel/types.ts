/** The `panel.get` payload (src/handlers/resolvers/panel.ts, M2-12). */
import type { NotFound } from '../../api';

export type ReadSurface = 'action' | 'mcp' | 'skill_md';

export interface PanelPosition {
  completed: string[];
  current?: string;
  skipped: string[];
  applicable: string[];
  unknownActivity?: string;
}

export interface PanelStep {
  key: string;
  statusId: string | null;
  /** The step's 1-based number in the served procedure (MCP, skill.md, check-case). */
  number: number;
  label: string | null;
  labelSource: 'owner' | 'llm' | 'deterministic';
  support: { n: number; N: number };
  because: Because[] | null;
  ownerDecides: boolean;
  /** Owner-accepted comment activities after this step (ADR-0032); absent when none. */
  alsoDone?: { label: string; cases: number }[];
  /** A rule step that doesn't apply to this item: the item's value for each failing condition. */
  notApplicable?: Because[];
  /** An undecided owner-decides step ahead: the split it will be, counted at its decision point. */
  ahead?: PanelSplit;
}

/** An owner-decides split: each option "taken of reached", and where the other cases went. */
export interface PanelSplit {
  /** The decision point: the step the options are counted from. */
  at: PanelStep | null;
  reached: number;
  options: { step: PanelStep; taken: number | null }[];
  others: { step: PanelStep; taken: number }[];
}

export interface Because {
  field: string;
  value: string;
  op: 'gt' | 'gte' | 'lt' | 'lte' | 'eq' | 'in';
  threshold: string | null;
}

export interface AgentRead {
  at: number;
  surface: ReadSurface;
  versionN: number;
  onBehalf?: string;
}

export interface PanelView {
  ok: true;
  procedureId: string | null;
  versionN: number | null;
  retired: boolean;
  position: PanelPosition | null;
  steps: PanelStep[];
  status: { id: string; name: string | null };
  lastAgentRead: AgentRead | null;
  split: PanelSplit | null;
  readsError: boolean;
  /** Open drift alerts on the current version (M3-04). */
  driftOpen: number;
  /** The served procedure's step count: "of y" in "Now: step x of y", whatever applies to this item. */
  stepCount: number;
  /** The admin kill switch (M4-07): the paused notice above Agents. Absent on older servers → off. */
  readonly killSwitch?: boolean;
}

export interface PanelApi {
  /** `panel.get`: the issue comes from the Forge context on the server, never from here. */
  get(): Promise<PanelView | NotFound>;
  /** Calls `onChange` when Jira reports the issue changed (Forge `JIRA_ISSUE_CHANGED`); returns the unsubscribe. Absent → no refresh. */
  onIssueChanged?(onChange: () => void): () => void;
}
