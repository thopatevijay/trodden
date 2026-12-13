/** Response shapes of the `drift.*` resolvers (src/handlers/resolvers/drift.ts, M3-04). */
import type { NotFound } from '../../../api';

export type DeviationKind = 'skipped' | 'extra' | 'order' | 'wrong_branch';

export interface DriftCase {
  id: string;
  /** Null when the viewer can't see the issue (deleted or no Browse); it still counts. */
  key: string | null;
}

export interface AlertView {
  id: string;
  deviationKey: string;
  kind: DeviationKind;
  label: string | null;
  statusId: string | null;
  k: number;
  windowN: number;
  deviated: DriftCase[];
  followed: DriftCase[];
  hidden: number;
}

export interface ResolvedView {
  id: string;
  kind: DeviationKind;
  label: string | null;
  statusId: string | null;
  resolution: 'reconfirmed' | 'revised' | 'exception';
  role: 'owner' | 'admin';
  at: number;
}

export interface ConformanceRate {
  conforming: number;
  checked: number;
  workflowChanged: number;
  rate: number | null;
}

export interface DriftListView {
  ok: true;
  procedureId: string;
  versionN: number | null;
  threshold: { k: number; n: number };
  alerts: AlertView[];
  resolved: ResolvedView[];
  rate: ConformanceRate | null;
  workflowChange: { statuses: { id: string; name: string | null }[]; firstSeenAt: number; checks: number; cases: DriftCase[] } | null;
  canDecide: boolean;
}

export type Decision = { ok: true; runId?: string } | { ok: false; error: 'CONFLICT' } | { ok: false; error: 'bad_request'; reason: string };

export interface BadgeView {
  ok: true;
  projectId: string;
  total: number;
  procedures: { procedureId: string; projectId: string; issueTypeId: string; versionN: number; open: number }[];
}

export interface DriftApi {
  list(procedureId: string): Promise<DriftListView | NotFound>;
  reconfirm(procedureId: string, alertId: string): Promise<Decision | NotFound>;
  exception(procedureId: string, alertId: string, note: string): Promise<Decision | NotFound>;
  revise(procedureId: string, alertId: string): Promise<Decision | NotFound>;
  /** Opens a work item in a new tab. */
  openIssue(key: string): void;
}
