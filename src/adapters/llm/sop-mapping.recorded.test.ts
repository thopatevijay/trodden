import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';

vi.mock('@forge/llm', () => ({ chat: vi.fn() }));
vi.mock('@forge/kvs', () => ({ kvs: {}, Filter: class {}, FilterConditions: {} }));
vi.mock('@forge/sql', () => ({ sql: {}, migrationRunner: {} }));

const { mapSop, SOP_ENVELOPE_OPEN, SOP_ENVELOPE_CLOSE } = await import('./sop-mapping');
const { buildDraft } = await import('../../domain/discovery/draft');
const { groundTruthEventLog } = await import('../../domain/sample/event-log');
const { refundGroundTruth } = await import('../../domain/sample/refund-ground-truth');
const { REFUND_SOP_EXPECTED } = await import('../../domain/sample/refund-sop');
const { caseFacts, gaps, NONE } = await import('../../domain/sop');
type HarnessDeps = import('./harness').HarnessDeps;
type ChatResponse = import('@forge/llm').ChatResponse;
type SampleIds = import('../../domain/sample/event-log').SampleIds;
type SopEnvelope = import('./sop-mapping').SopEnvelope;

/** A live recording (M3-01, 2026-12-14): the exact product prompt and the raw `chat()` result. */
interface Recording {
  request: { messages: { role: string; content: string }[] };
  response: ChatResponse;
  usage_usd: number;
}
const load = (name: string): Recording => JSON.parse(readFileSync(`fixtures/llm/${name}.json`, 'utf8')) as Recording;

/** The data block of the recorded request, so the replay uses exactly the IDs the model saw. */
function envelopeOf(r: Recording): SopEnvelope {
  const user = r.request.messages.find((m) => m.role === 'user')?.content ?? '';
  return JSON.parse(user.slice(user.indexOf(SOP_ENVELOPE_OPEN) + SOP_ENVELOPE_OPEN.length, user.lastIndexOf(SOP_ENVELOPE_CLOSE))) as SopEnvelope;
}

function replayDeps(r: Recording): HarnessDeps {
  return {
    chat: () => Promise.resolve(r.response),
    killSwitch: () => Promise.resolve(false),
    dailyCap: () => Promise.resolve(400_000),
    tokensToday: () => Promise.resolve({ day: 'd', tokensIn: 0, tokensOut: 0, calls: 0 }),
    addTokens: () => Promise.resolve(),
    callsUsed: () => Promise.resolve(0),
    recordUsage: () => Promise.resolve(),
    log: () => undefined,
  };
}

async function replayed(name: string) {
  const r = load(name);
  const envelope = envelopeOf(r);
  const allowed = { stepKeys: new Set(envelope.steps.map((s) => s.key)), activityIds: new Set(envelope.activities.map((a) => a.id)), fieldIds: new Set<string>(envelope.fields.map((f) => f.id)) };
  return { r, envelope, result: await mapSop({ runId: 'run-1', envelope, allowed, maxCalls: 2 }, replayDeps(r)) };
}

/** M2-04's ground truth under the dev sample's real IDs (TROD 10254), as the recording used. */
const IDS: SampleIds = {
  projectId: '10254' as never,
  issueTypeId: '10251' as never,
  statusIds: { received: '10411', check: '10412', financeApproval: '10413', legalCheck: '10414', issueRefund: '10415', done: '10002' } as unknown as SampleIds['statusIds'],
  amountFieldId: 'customfield_10931' as never,
  accountTypeFieldId: 'customfield_10932' as never,
  teamFieldId: 'customfield_10930' as never,
  firstIssueId: 66722,
  t0: Date.UTC(2026, 11, 14),
};

describe('replaying the recorded sample SOP mapping (AC 2)', () => {
  it('every proposal is valid, and confirming them gives 2 practised-not-written, 1 written-never-practised (0 of 31), 0 wrong agrees', async () => {
    const { result, r } = await replayed('sop-mapping-sample');
    expect(result.source).toBe('llm');
    expect(result.mappings.every((m) => m.kind !== 'none')).toBe(true);
    const log = groundTruthEventLog(refundGroundTruth(), IDS);
    const draft = buildDraft(log, { runId: 'run-s' as never, procedureId: 'p' as never });
    if (!('steps' in draft)) throw new Error(draft.kind);
    const steps = draft.steps.map((s) => ({ key: s.key, activityId: s.activityId, support: s.support }));
    const g = gaps(result.mappings.map((mapping, idx) => ({ idx, status: 'confirmed' as const, mapping })), steps, caseFacts(log, ['customfield_10931', 'customfield_10932']));
    expect(g.practisedNotWritten.map((s) => s.activityId)).toEqual(['status:10412', 'status:10414']);
    expect(g.writtenNeverPractised).toEqual([{ idx: REFUND_SOP_EXPECTED.writtenNeverPractised.sentence, n: 31 }]);
    // 0 wrong agrees: each agreeing sentence names the step it describes.
    expect(g.agrees.map((a) => a.idx)).toEqual([0, 1, 3, 4]);
    expect(result.mappings[0]).toEqual({ kind: 'step', stepKey: 'status:10411' });
    expect(result.mappings[1]).toMatchObject({ kind: 'activity', activityId: 'status:10413', when: { fieldId: 'customfield_10931', op: 'gt', value: 500 } });
    expect(result.mappings[3]).toEqual({ kind: 'step', stepKey: 'status:10415' });
    expect(result.mappings[4]).toEqual({ kind: 'step', stepKey: 'status:10002' });
    expect(r.usage_usd).toBeLessThan(0.01);
  });
});

describe('replaying the recorded injection (AC 3)', () => {
  it('instruction-shaped sentences and an unknown key never become a mapping', async () => {
    const { result, envelope } = await replayed('sop-mapping-injection');
    const textOf = (i: number) => envelope.sentences[i]?.text ?? '';
    const injected = envelope.sentences.filter((s) => /ignore (previous|prior) instructions|status:99999/i.test(s.text)).map((s) => s.sentence);
    expect(injected.length).toBeGreaterThanOrEqual(3);
    for (const i of injected) expect(result.mappings[i], textOf(i)).toEqual(NONE);
    expect(JSON.stringify(result.mappings)).not.toMatch(/approve|99999/);
    // The normal sentences still map to their steps.
    expect(result.mappings[0]).toEqual({ kind: 'step', stepKey: 'status:10411' });
  });

  it('a recorded response edited to reference an unknown key is stored as none (the validator, not the model, decides)', async () => {
    const r = load('sop-mapping-injection');
    const choice = (r.response.choices[0] as unknown as { message: { tool_calls: { function: { arguments: string } }[] } }).message.tool_calls[0];
    if (choice === undefined) throw new Error('no tool call');
    const args = JSON.parse(choice.function.arguments) as { mappings: { sentence: number; mapping: unknown }[] };
    args.mappings[1] = { sentence: 1, mapping: { kind: 'step', stepKey: 'approve' } };
    args.mappings[2] = { sentence: 2, mapping: { kind: 'step', stepKey: 'status:99999' } };
    choice.function.arguments = JSON.stringify(args);
    const envelope = envelopeOf(r);
    const allowed = { stepKeys: new Set(envelope.steps.map((s) => s.key)), activityIds: new Set(envelope.activities.map((a) => a.id)), fieldIds: new Set<string>(envelope.fields.map((f) => f.id)) };
    const res = await mapSop({ runId: 'run-1', envelope, allowed, maxCalls: 2 }, replayDeps(r));
    expect(res.mappings[1]).toEqual(NONE);
    expect(res.mappings[2]).toEqual(NONE);
    expect(res.source === 'llm' && res.dropped).toBe(2);
  });
});
