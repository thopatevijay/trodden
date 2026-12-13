/**
 * Panel payloads for tests and the design-review preview: the storyboard's $720 Enterprise refund
 * (sample workspace, M2-04) at "Check order and amount", shaped exactly as `panel.get` returns it.
 */
import type { PanelStep, PanelView } from './types';

const step = (statusId: string, label: string | null, n: number, extra: Partial<PanelStep> = {}): PanelStep => ({ key: `status:${statusId}`, statusId, label, labelSource: 'llm', support: { n, N: 50 }, because: null, ownerDecides: false, ...extra });

/** v1 of the sample procedure as the $720 Enterprise item sees it: both rule steps apply (counts from M2-04). */
export const REFUND_STEPS: PanelStep[] = [
  step('10401', 'Receive the refund request', 50),
  step('10402', 'Check order and amount', 50, { labelSource: 'deterministic' }),
  step('10403', 'Get finance approval', 9, { support: { n: 9, N: 9 }, because: [{ field: 'Amount', value: '720', op: 'gt', threshold: '500 USD' }] }),
  step('10404', 'Run the legal check', 7, { support: { n: 7, N: 7 }, because: [{ field: 'Account type', value: 'Enterprise', op: 'eq', threshold: null }] }),
  step('10405', 'Issue the refund', 50),
  step('10001', 'Close the request', 50),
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
  split: null,
  readsError: false,
  driftOpen: 0,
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
export const PARTIAL: PanelView = { ...APPROVED, lastAgentRead: null, readsError: true };
/** At "Issue the refund": the last step is next. */
export const AT_LAST: PanelView = { ...APPROVED, position: { completed: REFUND_STEPS.slice(0, 5).map((s) => s.key), current: 'status:10001', skipped: [], applicable: REFUND_STEPS.map((s) => s.key) }, status: { id: '10001', name: 'Done' } };
/**
 * A $50 item at Check, before a split with no rule: each option counted "taken of reached" from the
 * M2-04 event log (Check → Finance approval 9 of 50, Check → Issue refund 36 of 50; position.test.ts).
 */
const SPLIT_STEP: PanelStep = { ...(REFUND_STEPS[2] as PanelStep), because: null, ownerDecides: true, support: { n: 9, N: 50 } };
const PLAIN_STEPS = REFUND_STEPS.filter((s) => s.statusId !== '10403' && s.statusId !== '10404');
export const OWNER_DECIDES: PanelView = {
  ...APPROVED,
  steps: PLAIN_STEPS,
  position: { completed: ['status:10401'], current: 'status:10402', skipped: [], applicable: PLAIN_STEPS.map((s) => s.key) },
  split: { reached: 50, options: [{ step: SPLIT_STEP, taken: 9 }, { step: PLAIN_STEPS[2] as PanelStep, taken: 36 }] },
};
/** Before the first step (no status event read yet). */
export const NOT_STARTED: PanelView = { ...APPROVED, position: { completed: [], skipped: [], applicable: REFUND_STEPS.map((s) => s.key) } };

