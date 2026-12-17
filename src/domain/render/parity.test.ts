import { describe, expect, it } from 'vitest';
import { buildDraft } from '../discovery/draft';
import type { StepKey } from '../draft';
import type { FieldId, IssueTypeId, ProcedureId, ProjectId, RunId, StatusId } from '../ids';
import type { AcceptedActivity } from '../procedure/accepted';
import { buildVersionSteps, type VersionSteps } from '../procedure/version';
import { groundTruthEventLog, type SampleIds } from '../sample/event-log';
import { refundGroundTruth, type SampleActivity } from '../sample/refund-ground-truth';
import { renderProcedure, toEnvelopeText, toSkillMd, versionStepModels, type RenderNames, type VersionStepModel } from './procedure';

/**
 * M4-09 parity: the approved procedure page and the served surfaces (`skill.md`, MCP / action envelope)
 * render one version the same way: steps, order, labels, branches and counts. The fixture version is
 * the refund ground truth approved with an owner label edit, a rejected step, an accepted comment
 * activity, and its categorical branch (Account type = Business → Legal check).
 */
const IDS: SampleIds = {
  projectId: '10300' as ProjectId,
  issueTypeId: '10206' as IssueTypeId,
  statusIds: { received: '10401', check: '10402', financeApproval: '10403', legalCheck: '10404', issueRefund: '10405', done: '10001' } as Record<SampleActivity, StatusId>,
  amountFieldId: 'customfield_10900' as FieldId,
  accountTypeFieldId: 'customfield_10901' as FieldId,
  teamFieldId: 'customfield_10902' as FieldId,
  firstIssueId: 70000,
  t0: Date.UTC(2026, 11, 1),
};
const key = (a: SampleActivity): StepKey => `status:${IDS.statusIds[a]}` as StepKey;
const OWNER_LABEL = 'Finance signs off the refund';
const ACCEPTED: AcceptedActivity = { label: "Review the account's prior refunds", afterStepKey: key('check'), quote: 'checked the prior refunds on the account', sources: [], cases: 2 };

function fixtureVersion(): VersionSteps {
  const draft = buildDraft(groundTruthEventLog(refundGroundTruth(), IDS), { runId: 'run-parity' as RunId, procedureId: 'proc-parity' as ProcedureId });
  if (!('steps' in draft)) throw new Error(draft.kind);
  const built = buildVersionSteps(draft, { wording: { [key('financeApproval')]: OWNER_LABEL }, rejected: [key('received')] }, [], [ACCEPTED]);
  if (!built.ok) throw new Error(built.error);
  return built.steps;
}

const NAMES: RenderNames = {
  title: 'Refund',
  projectKey: 'TROD',
  statuses: { [key('received')]: 'Received', [key('check')]: 'Check', [key('financeApproval')]: 'Finance approval', [key('legalCheck')]: 'Legal check', [key('issueRefund')]: 'Issue refund', [key('done')]: 'Done' },
  fields: { customfield_10900: 'Amount', customfield_10901: 'Account type' },
  approver: null,
};

/** The served step line (`stepLine` in the renderer), rebuilt from a page step. */
const pageLine = (s: VersionStepModel): string =>
  `${s.number}. ${s.condition !== null ? `If ${s.condition}: ` : s.ownerDecides ? 'If the procedure owner decides it applies: ' : ''}${s.label}${s.team === null ? '' : ` (${s.team})`} · ${s.n} of ${s.N}`;
const servedLines = (text: string): string[] => text.split('\n').filter((l) => /^\d+\. /.test(l));

describe('approved page ↔ served render parity (M4-09)', () => {
  const v = fixtureVersion();
  const page = versionStepModels(v, NAMES);
  const model = renderProcedure({ n: 1, steps: v, approvedAt: Date.UTC(2026, 11, 17), fromCases: v.N }, NAMES, { showNames: false });

  it('the fixture has an owner label edit, a rejected step, an accepted activity and a categorical branch', () => {
    expect(v.rejected).toEqual([key('received')]);
    expect(v.steps.find((s) => s.key === key('financeApproval'))?.label).toMatchObject({ owner: OWNER_LABEL, source: 'owner' });
    expect(v.accepted).toHaveLength(1);
    expect(v.branches.some((b) => b.kind === 'rule' && 'op' in b.rule && (b.rule.op === 'eq' || b.rule.op === 'in'))).toBe(true);
  });

  it('the page model and skill.md give the same steps, in the same order, with the same labels, branches and counts', () => {
    const md = servedLines(toSkillMd(model, { serverUrl: null }));
    expect(page.map(pageLine)).toEqual(md);
    expect(md.length).toBe(v.steps.length);
  });

  it('the page model and the MCP / action envelope agree too, and carry the same accepted activity after the same step', () => {
    expect(page.map(pageLine)).toEqual(servedLines(toEnvelopeText(model)));
    expect(page.map((s) => s.alsoDone ?? [])).toEqual(model.steps.map((s) => s.alsoDone ?? []));
    expect(page.find((s) => s.alsoDone !== undefined)?.key).toBe(key('check'));
  });

  it('page-only fields: the owner edit reads as owner wording, the Jira name stays beside it, no rejected step', () => {
    const fin = page.find((s) => s.key === key('financeApproval'));
    expect(fin).toMatchObject({ label: OWNER_LABEL, source: 'owner', jiraName: 'Finance approval' });
    expect(page.map((s) => s.key)).not.toContain(key('received'));
    expect(page.find((s) => s.condition?.includes('Account type') === true)).toMatchObject({ key: key('legalCheck'), spine: null });
    // The served model is the page model minus the page-only fields, step for step.
    const served = (s: VersionStepModel): Record<string, unknown> => Object.fromEntries(Object.entries(s).filter(([k]) => !['key', 'spine', 'source', 'jiraName'].includes(k)));
    expect(page.map(served)).toEqual(model.steps);
  });
});
