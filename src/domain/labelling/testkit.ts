/**
 * Test-only: a draft whose step keys are the ones in the M0-04 recordings (`fixtures/llm/L1..L3, L9`),
 * the fictional refund process. The spine runs Open → … → Closed; Reopened is an owner-decides branch.
 */
import type { Draft, Step, StepKey } from '../draft';
import type { ActivityId, IssueId, ProcedureId, RunId } from '../ids';

export const RECORDED_NAMES: Readonly<Record<string, string>> = {
  'status:10001': 'Open',
  'status:10002': 'Triage',
  'status:10003': 'Finance approval',
  'status:10006': 'Legal check',
  'status:10004': 'Refund issued',
  'status:10007': 'Customer notified',
  'status:10008': 'Closed',
  'status:10009': 'Reopened',
};

const SPINE = ['status:10001', 'status:10002', 'status:10003', 'status:10006', 'status:10004', 'status:10007', 'status:10008'];
const N = 12;
const ids = (from: number, n: number): IssueId[] => Array.from({ length: n }, (_, i) => String(from + i) as IssueId);

const step = (key: string, n: number, first = 1000): Step => ({
  key: key as StepKey,
  activityId: key as ActivityId,
  label: { deterministic: null, llm: null },
  team: null,
  support: { n, N },
  evidenceKeys: ids(first, n),
});

export function recordedDraft(): Draft {
  const steps = [...SPINE.map((k, i) => step(k, i === 3 ? 9 : N, i === 3 ? 1003 : 1000)), step('status:10009', 3, 1000)];
  const edges = [
    ...SPINE.slice(1).map((to, i) => ({ from: SPINE[i] as StepKey, to: to as StepKey, cases: N })),
    { from: 'status:10008' as StepKey, to: 'status:10009' as StepKey, cases: 3 },
  ];
  return {
    runId: 'run-recorded' as RunId,
    procedureId: 'proc-recorded' as ProcedureId,
    N,
    steps,
    edges,
    branches: [{ kind: 'owner-decides', step: 'status:10009' as StepKey, activityId: 'status:10009' as ActivityId, decisionPoints: ['status:10008' as ActivityId], taken: 3, of: N, evidenceKeys: ids(1000, 3) }],
    exceptions: [],
  };
}

export const recordedName = (activityId: string): string => RECORDED_NAMES[activityId] ?? activityId;
