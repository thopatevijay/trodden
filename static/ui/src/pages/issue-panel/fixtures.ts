/**
 * Panel payloads for tests and the design-review preview: the storyboard's $720 Enterprise refund
 * (sample workspace, M2-04) at Jira status "CHK-AMT", shaped exactly as `panel.get` returns it. Steps
 * carry the LLM wording the live sample shows (#113/#114); the terse Jira name appears only as the status.
 */
import type { PanelStep, PanelView } from './types';

/** The served number (1-based) of each sample status in the 6-step procedure (render/procedure.ts order). */
const NUMBER: Readonly<Record<string, number>> = { '10401': 1, '10402': 2, '10403': 3, '10404': 4, '10405': 5, '10001': 6 };
const step = (statusId: string, label: string | null, n: number, extra: Partial<PanelStep> = {}): PanelStep => ({ key: `status:${statusId}`, statusId, number: NUMBER[statusId] ?? 0, label, labelSource: 'llm', support: { n, N: 50 }, because: null, ownerDecides: false, ...extra });

/** v1 of the sample procedure as the $720 Enterprise item sees it: both rule steps apply (counts from M2-04). */
export const REFUND_STEPS: PanelStep[] = [
  step('10401', 'Receive the refund request', 50),
  step('10402', 'Check the order and amount', 50),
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
  status: { id: '10402', name: 'CHK-AMT' },
  lastAgentRead: { at: READ_AT, surface: 'action', versionN: 1 },
  split: null,
  readsError: false,
  driftOpen: 0,
  stepCount: 6,
};

/** Jumped from Check straight to Issue refund: Finance approval and Legal check are "not done yet". */
export const SKIPPED: PanelView = {
  ...APPROVED,
  position: { completed: ['status:10401', 'status:10402'], current: 'status:10405', skipped: ['status:10403', 'status:10404'], applicable: APPROVED.position?.applicable ?? [] },
  status: { id: '10405', name: 'REFUND ISSUED' },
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
export const AT_LAST: PanelView = { ...APPROVED, position: { completed: REFUND_STEPS.slice(0, 5).map((s) => s.key), current: 'status:10001', skipped: [], applicable: REFUND_STEPS.map((s) => s.key) }, status: { id: '10001', name: 'CASE CLOSED' } };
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
  split: { at: REFUND_STEPS[1] as PanelStep, reached: 50, options: [{ step: SPLIT_STEP, taken: 9 }, { step: PLAIN_STEPS[2] as PanelStep, taken: 36 }], others: [] },
};
/** Before the first step (no status event read yet). */
export const NOT_STARTED: PanelView = { ...APPROVED, position: { completed: [], skipped: [], applicable: REFUND_STEPS.map((s) => s.key) } };

/**
 * v2 after Watch → Revise (M3-GATE run 1, #30), the $720 item at Check: Finance approval stays a rule
 * (11 of 11 from the 60 cases), Legal check became an owner-decides step (7 of 60), decided after
 * Finance approval. Six steps, as MCP serves them; no split yet (Finance approval is next).
 */
const V2_STEPS: PanelStep[] = [
  step('10401', 'Receive the refund request', 60, { support: { n: 60, N: 60 } }),
  step('10402', 'Check the order and amount', 60, { support: { n: 60, N: 60 } }),
  step('10403', 'Get finance approval', 11, { support: { n: 11, N: 11 }, because: [{ field: 'Amount', value: '720', op: 'gt', threshold: '500 USD' }] }),
  step('10404', 'Run the legal check', 7, { support: { n: 7, N: 60 }, ownerDecides: true }),
  step('10405', 'Issue the refund', 60, { support: { n: 60, N: 60 } }),
  step('10001', 'Close the request', 60, { support: { n: 60, N: 60 } }),
];
/** The owner-decides row ahead names both arms, counted at its decision point (Finance approval, 11 cases). */
const withAhead = (st: PanelStep): PanelStep => (st.ownerDecides ? { ...st, ahead: { at: V2_STEPS[2] as PanelStep, reached: 11, options: [{ step: st, taken: 2 }, { step: V2_STEPS[4] as PanelStep, taken: 9 }], others: [] } } : st);
export const V2_OWNER_DECIDES_AHEAD: PanelView = {
  ...APPROVED,
  versionN: 2,
  steps: V2_STEPS.map(withAhead),
  position: { completed: ['status:10401'], current: 'status:10402', skipped: [], applicable: V2_STEPS.filter((s) => !s.ownerDecides).map((s) => s.key) },
  lastAgentRead: { at: READ_AT, surface: 'mcp', versionN: 2 },
};

const v2Step = (statusId: string): PanelStep => V2_STEPS.find((st) => st.statusId === statusId) as PanelStep;

/** v2, the $720 item at Finance approval: the owner choice is next (Legal check 2 of 11, Issue the refund 9 of 11). */
export const V2_AT_FINANCE: PanelView = {
  ...V2_OWNER_DECIDES_AHEAD,
  steps: V2_STEPS.filter((st) => !st.ownerDecides),
  position: { completed: ['status:10401', 'status:10402'], current: 'status:10403', skipped: [], applicable: V2_STEPS.filter((st) => !st.ownerDecides).map((st) => st.key) },
  status: { id: '10403', name: 'FIN-APPR' },
  split: { at: v2Step('10403'), reached: 11, options: [{ step: v2Step('10404'), taken: 2 }, { step: v2Step('10405'), taken: 9 }], others: [] },
};

/** v2, a $50 Business item at Check: Finance approval doesn't apply; Legal check 5 of 60 or Issue the refund 44 of 60. */
const SMALL_STEPS = V2_STEPS.filter((st) => !st.ownerDecides).map((st) => (st.statusId === '10403' ? { ...st, because: null, notApplicable: [{ field: 'Amount', value: '50', op: 'gt' as const, threshold: null }] } : st));
export const V2_SMALL_AT_CHECK: PanelView = {
  ...V2_OWNER_DECIDES_AHEAD,
  steps: SMALL_STEPS,
  position: { completed: ['status:10401'], current: 'status:10402', skipped: [], applicable: SMALL_STEPS.filter((st) => st.notApplicable === undefined).map((st) => st.key) },
  split: { at: v2Step('10402'), reached: 60, options: [{ step: v2Step('10404'), taken: 5 }, { step: v2Step('10405'), taken: 44 }], others: [{ step: v2Step('10403'), taken: 11 }] },
};

/** v2 at Check with an accepted activity anchored to the owner-decides step (ADR-0032, #112). */
export const V2_ACCEPTED_UNDER_OWNER_DECIDES: PanelView = {
  ...V2_OWNER_DECIDES_AHEAD,
  steps: V2_STEPS.map(withAhead).map((st) => (st.ownerDecides ? { ...st, alsoDone: [{ label: 'Log the contract clause', cases: 3 }] } : st)),
};
