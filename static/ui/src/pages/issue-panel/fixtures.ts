/**
 * Panel payloads for tests and the design-review preview: the storyboard's $720 Enterprise refund
 * (sample workspace, M2-04) at "Check order and amount", shaped exactly as `panel.get` returns it.
 */
import type { PanelStep, PanelView } from './types';

const step = (statusId: string, label: string | null, labelSource: PanelStep['labelSource'] = 'llm'): PanelStep => ({ key: `status:${statusId}`, statusId, label, labelSource });

export const REFUND_STEPS: PanelStep[] = [
  step('10401', 'Receive the refund request'),
  step('10402', 'Check order and amount', 'deterministic'),
  step('10403', 'Get finance approval'),
  step('10404', 'Run the legal check'),
  step('10405', 'Issue the refund'),
  step('10001', null),
];

/** 10:42 UTC on 13 Dec 2026. */
export const READ_AT = Date.UTC(2026, 11, 13, 10, 42);

export const APPROVED: PanelView = {
  ok: true,
  procedureId: 'proc-1',
  versionN: 1,
  retired: false,
  position: { completed: ['status:10401'], current: 'status:10402', skipped: [], applicable: REFUND_STEPS.map((s) => s.key) },
  steps: REFUND_STEPS,
  status: { id: '10402', name: 'Check order and amount' },
  lastAgentRead: { at: READ_AT, surface: 'action', versionN: 1 },
};

/** Jumped from Check straight to Issue refund: Finance approval and Legal check are "not done yet". */
export const SKIPPED: PanelView = {
  ...APPROVED,
  position: { completed: ['status:10401', 'status:10402'], current: 'status:10405', skipped: ['status:10403', 'status:10404'], applicable: APPROVED.position?.applicable ?? [] },
  status: { id: '10405', name: 'Issue refund' },
};

export const WORKFLOW_CHANGED: PanelView = {
  ...APPROVED,
  position: { completed: ['status:10401', 'status:10402'], skipped: [], applicable: APPROVED.position?.applicable ?? [], unknownActivity: 'status:10999' },
  status: { id: '10999', name: 'Waiting for customer' },
};

export const NO_VERSION: PanelView = { ...APPROVED, versionN: null, position: null, steps: [], lastAgentRead: null };
export const RETIRED: PanelView = { ...NO_VERSION, retired: true };
export const NO_READS: PanelView = { ...APPROVED, lastAgentRead: null };
