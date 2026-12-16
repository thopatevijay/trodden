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
  split: { reached: number; options: { step: PanelStep; taken: number | null }[] } | null;
  readsError: boolean;
  /** Open drift alerts on the current version (M3-04). */
  driftOpen: number;
  /** The served procedure's step count: "of y" in "Now: step x of y", whatever applies to this item. */
  stepCount: number;
}

export interface PanelApi {
  /** `panel.get`: the issue comes from the Forge context on the server, never from here. */
  get(): Promise<PanelView | NotFound>;
}
