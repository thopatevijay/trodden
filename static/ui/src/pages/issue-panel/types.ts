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
  label: string | null;
  labelSource: 'owner' | 'llm' | 'deterministic';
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
}

export interface PanelApi {
  /** `panel.get`: the issue comes from the Forge context on the server, never from here. */
  get(): Promise<PanelView | NotFound>;
}
