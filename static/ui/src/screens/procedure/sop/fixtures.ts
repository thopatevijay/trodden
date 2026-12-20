/**
 * Test and preview fixtures for the SOP panel (M3-02). The populated view is built the way the server
 * builds it, from the recorded M3-01 live mapping. Not imported by product code.
 */
import recording from '../../../../../../fixtures/llm/sop-mapping-sample.json';
import { buildDraft } from '../../../../../../src/domain/discovery/draft';
import { groundTruthEventLog, type SampleIds } from '../../../../../../src/domain/sample/event-log';
import { refundGroundTruth } from '../../../../../../src/domain/sample/refund-ground-truth';
import { caseFacts, countMapping, gaps as domainGaps, validateMappings } from '../../../../../../src/domain/sop';
import { REFUND_SOP, splitSop } from './shared';
import type { SentenceView, SopMapping, SopStatus, SopView } from './sopApi';

/**
 * The populated view, built the way the server builds it: the recorded M3-01 live mapping
 * (`fixtures/llm/sop-mapping-sample.json`) validated, confirmed, and counted by the domain core over
 * M2-04's ground truth under the dev sample's real IDs.
 */
export function recordedView(confirmAll: boolean, confirmFirst = 0): SopView {
  const rec = recording as unknown as { response: { choices: { message: { tool_calls: { function: { arguments: string } }[] } }[] } };
  const args = JSON.parse(rec.response.choices[0]?.message.tool_calls[0]?.function.arguments ?? '{}') as unknown;
  const S = { received: '10411', check: '10412', financeApproval: '10413', legalCheck: '10414', issueRefund: '10415', done: '10002' };
  const ids = { projectId: '10254', issueTypeId: '10251', statusIds: S, amountFieldId: 'customfield_10931', accountTypeFieldId: 'customfield_10932', teamFieldId: 'customfield_10930', firstIssueId: 66722, t0: Date.UTC(2026, 11, 14) } as unknown as SampleIds;
  const log = groundTruthEventLog(refundGroundTruth(), ids);
  const draft = buildDraft(log, { runId: 'run-s' as never, procedureId: 'p' as never });
  if (!('steps' in draft)) throw new Error(draft.kind);
  const steps = draft.steps.map((s) => ({ key: s.key, activityId: s.activityId, support: s.support, label: null as string | null }));
  const facts = caseFacts(log, ['customfield_10931', 'customfield_10932']);
  const split = splitSop(REFUND_SOP);
  if (!split.ok) throw new Error(split.error);
  const allowed = { stepKeys: new Set(steps.map((s) => s.key)), activityIds: new Set(Object.values(S).map((id) => `status:${id}`)), fieldIds: new Set(['customfield_10931', 'customfield_10932']) };
  const mapped = validateMappings(args, split.sentences.length, allowed);
  if (mapped === null) throw new Error('no mappings');
  const names: Record<string, string> = { '10411': 'Received', '10412': 'Check order and amount', '10413': 'Finance approval', '10414': 'Legal check', '10415': 'Issue refund', '10002': 'Done' };
  const sentences: SentenceView[] = split.sentences.map((s) => {
    // The server's domain type, seen through the UI's response type (the JSON the resolver returns).
    const m = (mapped.mappings[s.idx] ?? { kind: 'none' }) as unknown as SopMapping;
    const done = confirmAll || s.idx < confirmFirst;
    return { idx: s.idx, text: s.text, proposal: m, proposalSource: 'llm', decision: done ? 'confirm' : null, mapping: done ? m : null, count: countMapping(m as never, steps, facts) };
  });
  const states = sentences.map((s) => (s.decision === 'confirm' ? { idx: s.idx, status: 'confirmed' as const, mapping: s.mapping ?? { kind: 'none' as const } } : { idx: s.idx, status: 'pending' as const, proposal: s.proposal ?? { kind: 'none' as const } }));
  return {
    ok: true,
    state: 'mapped',
    rev: 1,
    basis: { versionN: 1, countsAvailable: true },
    sentences,
    gaps: domainGaps(states as never, steps, facts) as SopView['gaps'],
    steps,
    allowed: { activities: Object.entries(names).map(([id, name]) => ({ id: `status:${id}`, name })), fields: [{ id: 'customfield_10931', name: 'Amount' }, { id: 'customfield_10932', name: 'Account type' }], ops: ['eq', 'neq', 'lt', 'lte', 'gt', 'gte', 'in'] },
    canDecide: true,
  };
}

export const EMPTY: SopView = { ok: true, state: 'none', rev: null, basis: { versionN: 1, countsAvailable: true }, sentences: [], gaps: null, steps: [], allowed: { activities: [], fields: [], ops: [] }, canDecide: true };
export const mappedStatus = (source: 'llm' | 'fallback', reason: string | null = null): SopStatus => ({ ok: true, state: 'mapped', rev: 1, sentences: 5, source, reason });

/** The recorded view after a fallback: every proposal `none`. */
export function fallbackView(): SopView {
  const v = recordedView(false);
  const sentences: SentenceView[] = v.sentences.map((x) => ({ ...x, proposal: { kind: 'none' }, proposalSource: 'fallback', count: null }));
  // As the server counts it: no proposal means "couldn't match"; nothing is pending.
  return { ...v, sentences, gaps: v.gaps === null ? null : { ...v.gaps, couldntMatch: sentences.map((s) => s.idx), pending: [], agrees: [], writtenNeverPractised: [], practisedNotWritten: v.steps } };
}
