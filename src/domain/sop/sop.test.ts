import { describe, expect, it } from 'vitest';
import { buildDraft } from '../discovery/draft';
import type { FieldId, IssueTypeId, ProcedureId, ProjectId, RunId } from '../ids';
import { groundTruthEventLog, type SampleIds } from '../sample/event-log';
import { REFUND_SOP, REFUND_SOP_EXPECTED } from '../sample/refund-sop';
import { refundGroundTruth } from '../sample/refund-ground-truth';
import { countMapping, holds, type StepSupport } from './count';
import { caseFacts } from './facts';
import { gaps, type SentenceState } from './gaps';
import { NONE, type AllowedSets, type SopMapping } from './grammar';
import { SOP_MAX_CHARS, SOP_MAX_SENTENCES, splitSop } from './sentences';
import { validateMapping, validateMappings } from './validate';

describe('splitSop', () => {
  it('splits bullets, numbered and lettered lists, and line breaks; strips the markers', () => {
    const r = splitSop('- Log the request.\n* Check the amount\n• Pay it\n1. First step.\n2) Second step\n(a) Lettered one\nb. Another');
    expect(r.ok && r.sentences.map((s) => s.text)).toEqual(['Log the request.', 'Check the amount', 'Pay it', 'First step.', 'Second step', 'Lettered one', 'Another']);
  });

  it('splits sentences on . ! ? and keeps abbreviations and decimals together', () => {
    const r = splitSop('Refunds over 500.50 need approval. Then pay it! Done? Yes, e.g. by card.');
    expect(r.ok && r.sentences.map((s) => s.text)).toEqual(['Refunds over 500.50 need approval.', 'Then pay it!', 'Done?', 'Yes, e.g. by card.']);
  });

  it('splits CJK and Devanagari full stops without spaces', () => {
    const cjk = splitSop('申请到达后登记。金额超过500需要财务批准。');
    expect(cjk.ok && cjk.sentences.map((s) => s.text)).toEqual(['申请到达后登记。', '金额超过500需要财务批准。']);
    const hi = splitSop('अनुरोध दर्ज करें। राशि की जाँच करें।');
    expect(hi.ok && hi.sentences.map((s) => s.text)).toEqual(['अनुरोध दर्ज करें।', 'राशि की जाँच करें।']);
  });

  it('gives stable indexes and content hashes', () => {
    const a = splitSop('One step.\nTwo step.');
    const b = splitSop('One   step.\n\n  Two step.  ');
    expect(a.ok && a.sentences.map((s) => [s.idx, s.hash])).toEqual(b.ok && b.sentences.map((s) => [s.idx, s.hash]));
    expect(a.ok && a.sentences[0]?.hash).toMatch(/^[0-9a-f]{8}$/);
    expect(a.ok && a.sentences[0]?.hash).not.toBe(a.ok && a.sentences[1]?.hash);
  });

  it('refuses over the caps with a typed error, never truncating; refuses empty text', () => {
    expect(splitSop('x'.repeat(SOP_MAX_CHARS + 1))).toEqual({ ok: false, error: 'too_long', limit: SOP_MAX_CHARS, actual: SOP_MAX_CHARS + 1 });
    expect(splitSop(Array.from({ length: SOP_MAX_SENTENCES + 1 }, (_, i) => `Step ${i}.`).join('\n'))).toMatchObject({ ok: false, error: 'too_many_sentences', limit: SOP_MAX_SENTENCES });
    expect(splitSop(Array.from({ length: SOP_MAX_SENTENCES }, (_, i) => `Step ${i}.`).join('\n')).ok).toBe(true);
    expect(splitSop('  \n - \n')).toEqual({ ok: false, error: 'empty' });
  });
});

const ALLOWED: AllowedSets = { stepKeys: new Set(['status:1', 'status:2']), activityIds: new Set(['status:1', 'status:2', 'status:9']), fieldIds: new Set(['customfield_1']) };

describe('validate', () => {
  it('keeps a known step, a known activity, and a known activity with a valid condition', () => {
    expect(validateMapping({ kind: 'step', stepKey: 'status:1' }, ALLOWED)).toEqual({ kind: 'step', stepKey: 'status:1' });
    expect(validateMapping({ kind: 'activity', activityId: 'status:9' }, ALLOWED)).toEqual({ kind: 'activity', activityId: 'status:9' });
    expect(validateMapping({ kind: 'activity', activityId: 'status:2', when: { fieldId: 'customfield_1', op: 'lt', value: 100 } }, ALLOWED)).toEqual({ kind: 'activity', activityId: 'status:2', when: { fieldId: 'customfield_1', op: 'lt', value: 100 } });
    expect(validateMapping({ kind: 'activity', activityId: 'status:2', when: { fieldId: 'customfield_1', op: 'in', value: ['a', 'b'] } }, ALLOWED)).toMatchObject({ when: { op: 'in', value: ['a', 'b'] } });
  });

  it('an unknown step key, activity ID, field ID or operator → none; nothing is repaired', () => {
    expect(validateMapping({ kind: 'step', stepKey: 'status:404' }, ALLOWED)).toEqual(NONE);
    expect(validateMapping({ kind: 'step', stepKey: 'Approve' }, ALLOWED)).toEqual(NONE);
    expect(validateMapping({ kind: 'activity', activityId: 'status:404' }, ALLOWED)).toEqual(NONE);
    expect(validateMapping({ kind: 'activity', activityId: 'status:2', when: { fieldId: 'customfield_404', op: 'lt', value: 1 } }, ALLOWED)).toEqual(NONE);
    expect(validateMapping({ kind: 'activity', activityId: 'status:2', when: { fieldId: 'customfield_1', op: 'between', value: 1 } }, ALLOWED)).toEqual(NONE);
    expect(validateMapping({ kind: 'activity', activityId: 'status:2', when: { fieldId: 'customfield_1', op: 'lt', value: '100' } }, ALLOWED)).toEqual(NONE);
    expect(validateMapping({ kind: 'approve' }, ALLOWED)).toEqual(NONE);
    expect(validateMapping('status:1', ALLOWED)).toEqual(NONE);
  });

  it('gives every sentence exactly one mapping: missing → none, out of range or repeated → dropped', () => {
    const r = validateMappings({ mappings: [{ sentence: 0, mapping: { kind: 'step', stepKey: 'status:1' } }, { sentence: 0, mapping: { kind: 'step', stepKey: 'status:2' } }, { sentence: 7, mapping: { kind: 'none' } }, { sentence: 2, mapping: { kind: 'step', stepKey: 'nope' } }] }, 3, ALLOWED);
    expect(r).toEqual({ mappings: [{ kind: 'step', stepKey: 'status:1' }, NONE, NONE], dropped: 3 });
    expect(validateMappings({ steps: [] }, 3, ALLOWED)).toBeNull();
  });
});

/** M2-04's ground truth with status and field IDs, as in the sample tests. */
const IDS: SampleIds = {
  projectId: '10300' as ProjectId,
  issueTypeId: '10206' as IssueTypeId,
  statusIds: { received: '10401', check: '10402', financeApproval: '10403', legalCheck: '10404', issueRefund: '10405', done: '10001' } as unknown as SampleIds['statusIds'],
  amountFieldId: 'customfield_10900' as FieldId,
  accountTypeFieldId: 'customfield_10901' as FieldId,
  teamFieldId: 'customfield_10902' as FieldId,
  firstIssueId: 70000,
  t0: Date.UTC(2026, 11, 1),
};
const LOG = groundTruthEventLog(refundGroundTruth(), IDS);
const DRAFT = buildDraft(LOG, { runId: 'run-s' as RunId, procedureId: 'proc-s' as ProcedureId });
if (!('steps' in DRAFT)) throw new Error(DRAFT.kind);
const STEPS: StepSupport[] = DRAFT.steps.map((s) => ({ key: s.key, activityId: s.activityId, support: s.support }));
const FACTS = caseFacts(LOG, ['customfield_10900', 'customfield_10901']);
const AMOUNT = 'customfield_10900' as FieldId;
const step = (k: string): SopMapping => ({ kind: 'step', stepKey: `status:${k}` as never });

describe('count on the M2-04 ground truth', () => {
  it('facts hold activity IDs and rule-field values only', () => {
    expect(FACTS).toHaveLength(50);
    expect(Object.keys(FACTS[0]?.attributes ?? {}).sort()).toEqual(['customfield_10900', 'customfield_10901']);
    expect(JSON.stringify(FACTS)).not.toMatch(/Refund|Support|Finance approvals/);
  });

  it('a step mapping is the step support; an activity with a condition counts k of n over the cases', () => {
    expect(countMapping(step('10403'), STEPS, FACTS)).toEqual({ k: 9, n: 50 });
    expect(countMapping({ kind: 'activity', activityId: 'status:10403' as never, when: { fieldId: AMOUNT, op: 'gt', value: 500 } }, STEPS, FACTS)).toEqual({ k: 9, n: 9 });
    expect(countMapping({ kind: 'activity', activityId: 'status:10403' as never, when: { fieldId: AMOUNT, op: 'lt', value: 100 } }, STEPS, FACTS)).toEqual({ k: 0, n: 31 });
    expect(countMapping({ kind: 'activity', activityId: 'status:10404' as never, when: { fieldId: 'customfield_10901' as FieldId, op: 'eq', value: 'Enterprise' } }, STEPS, FACTS)).toEqual({ k: 7, n: 7 });
    expect(countMapping({ kind: 'activity', activityId: 'status:10404' as never }, STEPS, FACTS)).toEqual({ k: 7, n: 50 });
    expect(countMapping(NONE, STEPS, FACTS)).toBeNull();
  });

  it('a missing or wrongly typed value never matches; neq needs a value', () => {
    expect(holds({ fieldId: AMOUNT, op: 'lt', value: 100 }, {})).toBe(false);
    expect(holds({ fieldId: AMOUNT, op: 'lt', value: 100 }, { [AMOUNT]: '50' })).toBe(false);
    expect(holds({ fieldId: AMOUNT, op: 'neq', value: 'Enterprise' }, {})).toBe(false);
    expect(holds({ fieldId: AMOUNT, op: 'neq', value: 'Enterprise' }, { [AMOUNT]: 'Personal' })).toBe(true);
  });
});

describe('gaps on the ground truth with the sample SOP (all proposals confirmed)', () => {
  const split = splitSop(REFUND_SOP);
  if (!split.ok) throw new Error(split.error);
  /** The mappings a correct mapper gives the sample SOP. The live recording (fixtures/llm) is checked against the same gaps. */
  const CORRECT: SopMapping[] = [
    step('10401'),
    step('10403'),
    { kind: 'activity', activityId: 'status:10403' as never, when: { fieldId: AMOUNT, op: 'lt', value: 100 } },
    step('10405'),
    step('10001'),
  ];
  const confirmed: SentenceState[] = CORRECT.map((mapping, idx) => ({ idx, status: 'confirmed', mapping }));

  it('the sample SOP splits into its 5 sentences', () => {
    expect(split.sentences).toHaveLength(REFUND_SOP_EXPECTED.sentences);
  });

  it('gives exactly 2 practised-not-written, 1 written-never-practised (0 of 31) and 4 agrees', () => {
    const g = gaps(confirmed, STEPS, FACTS);
    expect(g.practisedNotWritten.map((s) => s.activityId)).toEqual(['status:10402', 'status:10404']);
    expect(g.writtenNeverPractised).toEqual([{ idx: REFUND_SOP_EXPECTED.writtenNeverPractised.sentence, n: REFUND_SOP_EXPECTED.writtenNeverPractised.n }]);
    expect(g.agrees).toEqual([{ idx: 0, k: 50, n: 50 }, { idx: 1, k: 9, n: 50 }, { idx: 3, k: 50, n: 50 }, { idx: 4, k: 50, n: 50 }]);
    expect(g.couldntMatch).toEqual([]);
    expect(g.pending).toEqual([]);
  });

  it('only confirmed mappings count: pending proposals are in no list; rejected and none are "couldn\'t match"', () => {
    const states: SentenceState[] = [
      { idx: 0, status: 'pending', proposal: step('10401') },
      { idx: 1, status: 'rejected' },
      { idx: 2, status: 'pending', proposal: NONE },
      { idx: 3, status: 'confirmed', mapping: step('10405') },
      { idx: 4, status: 'confirmed', mapping: NONE },
    ];
    const g = gaps(states, STEPS, FACTS);
    expect(g.pending).toEqual([0]);
    expect(g.couldntMatch).toEqual([1, 2, 4]);
    expect(g.agrees).toEqual([{ idx: 3, k: 50, n: 50 }]);
    expect(g.practisedNotWritten).toHaveLength(5);
  });
});
