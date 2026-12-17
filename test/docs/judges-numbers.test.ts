/**
 * The judges' guide's numbers (M4-01): every value in `JUDGES.md`'s "Expected numbers" table is derived
 * here from M2-04's ground truth (`src/domain/sample/refund-ground-truth.ts`) through the real domain
 * (mining, decision rules, SOP gaps, conformance replay, drift, rate), written in
 * `docs/evidence/sample-expected.json`, and quoted in `JUDGES.md`. The three must agree.
 *
 * The SOP gaps replay the recorded Forge LLM mapping of the sample SOP (`fixtures/llm/sop-mapping-sample.json`,
 * M3-01), with every proposal confirmed, as the storyboard does. No live call; $0.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';

vi.mock('@forge/llm', () => ({ chat: vi.fn() }));
vi.mock('@forge/kvs', () => ({ kvs: {}, Filter: class {}, FilterConditions: {} }));
vi.mock('@forge/sql', () => ({ sql: {}, migrationRunner: {} }));

const { mapSop, SOP_ENVELOPE_OPEN, SOP_ENVELOPE_CLOSE } = await import('../../src/adapters/llm/sop-mapping');
const { buildDraft } = await import('../../src/domain/discovery/draft');
const { mine, MIN_ACTIVITIES, MIN_CASES } = await import('../../src/domain/mining');
const { toPlain } = await import('../../src/domain/rules/condition');
const { buildVersionSteps } = await import('../../src/domain/procedure/version');
const { replay, conformanceRate, evaluateDrift, DEFAULT_DRIFT, NO_DECISIONS } = await import('../../src/domain/conformance');
const { caseFacts, gaps } = await import('../../src/domain/sop');
const { groundTruthEventLog } = await import('../../src/domain/sample/event-log');
const { refundGroundTruth, GROUND_TRUTH_ID } = await import('../../src/domain/sample/refund-ground-truth');
const { REFUND_SOP } = await import('../../src/domain/sample/refund-sop');
const { SAMPLE_TOTAL } = await import('../../src/domain/sample/plan');
const { simulateBatch } = await import('../../src/domain/sample/simulate');

type SampleIds = import('../../src/domain/sample/event-log').SampleIds;
type GroundTruthCase = import('../../src/domain/sample/refund-ground-truth').GroundTruthCase;
type SampleActivity = import('../../src/domain/sample/refund-ground-truth').SampleActivity;
type Draft = import('../../src/domain/draft').Draft;
type Case = import('../../src/domain/history').Case;
type HarnessDeps = import('../../src/adapters/llm/harness').HarnessDeps;
type SopEnvelope = import('../../src/adapters/llm/sop-mapping').SopEnvelope;
type ChatResponse = import('@forge/llm').ChatResponse;

/** The dev sample's IDs the SOP recording was made against (TROD 10254, M3-01), so the mapping's keys resolve. */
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
const FIELD_NAMES: Record<string, string> = { [IDS.amountFieldId]: 'Amount', [IDS.accountTypeFieldId]: 'Account type' };
const keyOf = (a: SampleActivity): string => `status:${IDS.statusIds[a]}`;
const of = (n: number, N: number): string => `${n} of ${N}`;

function draftOf(log: readonly Case[]): Draft {
  const d = buildDraft(log, { runId: 'run-judges' as never, procedureId: 'proc-judges' as never });
  if (!('steps' in d)) throw new Error(d.kind);
  return d;
}

function stepSupport(d: Draft, a: SampleActivity): string {
  const s = d.steps.find((x) => x.key === keyOf(a));
  if (s === undefined) throw new Error(`no step ${a}`);
  return of(s.support.n, s.support.N);
}

function rule(d: Draft, a: SampleActivity): { text: string; support: string } {
  const b = d.branches.find((x) => x.step === keyOf(a));
  if (b?.kind !== 'rule') throw new Error(`no rule on ${a}`);
  return { text: toPlain(b.rule, FIELD_NAMES), support: of(b.support.n, b.support.N) };
}

/** Replays the recorded sample-SOP mapping through the product's validator, then confirms every proposal. */
async function sopGaps(log: readonly Case[], d: Draft) {
  const r = JSON.parse(readFileSync('fixtures/llm/sop-mapping-sample.json', 'utf8')) as { request: { messages: { role: string; content: string }[] }; response: ChatResponse };
  const user = r.request.messages.find((m) => m.role === 'user')?.content ?? '';
  const envelope = JSON.parse(user.slice(user.indexOf(SOP_ENVELOPE_OPEN) + SOP_ENVELOPE_OPEN.length, user.lastIndexOf(SOP_ENVELOPE_CLOSE))) as SopEnvelope;
  const deps: HarnessDeps = {
    chat: () => Promise.resolve(r.response),
    killSwitch: () => Promise.resolve(false),
    dailyCap: () => Promise.resolve(400_000),
    tokensToday: () => Promise.resolve({ day: 'd', tokensIn: 0, tokensOut: 0, calls: 0 }),
    addTokens: () => Promise.resolve(),
    callsUsed: () => Promise.resolve(0),
    recordUsage: () => Promise.resolve(),
    log: () => undefined,
  };
  const allowed = { stepKeys: new Set(envelope.steps.map((s) => s.key)), activityIds: new Set(envelope.activities.map((a) => a.id)), fieldIds: new Set<string>(envelope.fields.map((f) => f.id)) };
  const mapped = await mapSop({ runId: 'run-judges', envelope, allowed, maxCalls: 2 }, deps);
  const steps = d.steps.map((s) => ({ key: s.key, activityId: s.activityId, support: s.support }));
  const states = mapped.mappings.map((mapping, idx) => ({ idx, status: 'confirmed' as const, mapping }));
  return { sentences: envelope.sentences.length, g: gaps(states, steps, caseFacts(log, [IDS.amountFieldId, IDS.accountTypeFieldId])) };
}

/** Every number a judge sees on the sample, keyed as `JUDGES.md`'s table keys them. */
async function deriveExpected(): Promise<Record<string, string | number>> {
  const truth = refundGroundTruth();
  const log = groundTruthEventLog(truth, IDS);
  const v1Draft = draftOf(log);
  const mined = mine(log);
  if (mined.kind !== 'mined') throw new Error(mined.kind);
  const rework = mined.reworkLoops.find((l) => l.to === keyOf('check'));
  if (rework === undefined) throw new Error('no rework loop back to check');
  const finance = rule(v1Draft, 'financeApproval');
  const legal = rule(v1Draft, 'legalCheck');
  const { sentences, g } = await sopGaps(log, v1Draft);
  const never = g.writtenNeverPractised[0];
  if (never === undefined || g.writtenNeverPractised.length !== 1) throw new Error('expected one written-never-practised sentence');

  // "Simulate new work": the first batch, resolved after v1 was approved, replayed against v1.
  const v1 = buildVersionSteps(v1Draft, { wording: {}, rejected: [] }, [...new Set(log.flatMap((c) => c.events.map((e) => e.activityId)))]);
  if (!v1.ok) throw new Error(v1.error);
  const approvedAt = Math.max(...log.map((c) => c.resolvedAt));
  const batch: GroundTruthCase[] = simulateBatch(SAMPLE_TOTAL).map((c) => ({ index: c.index, amount: c.amount ?? 0, accountType: c.accountType ?? 'Business', rework: false, steps: c.steps }));
  const batchLog = groundTruthEventLog(batch, IDS);
  const checks = batchLog.map((c) => {
    const r = replay(c, v1.steps);
    return { issueId: c.issueId, resolvedAt: c.resolvedAt, verdict: r.verdict, deviationKeys: r.deviations.map((x) => x.key) };
  });
  const skipLegal = `skipped:${keyOf('legalCheck')}`;
  const hits = evaluateDrift(checks, approvedAt, NO_DECISIONS);
  const alert = hits.find((h) => h.deviationKey === skipLegal);
  if (alert === undefined || hits.length !== 1) throw new Error('expected exactly one drift alert, on the legal check');
  const rate = conformanceRate(checks.map((c) => c.verdict));

  // "Revise to v2": re-mined from the 50 cases plus the simulated batch.
  const v2Draft = draftOf([...log, ...batchLog]);
  const v2Legal = v2Draft.branches.find((b) => b.step === keyOf('legalCheck'));

  return {
    sample_cases_resolved: log.length,
    sample_items_open: SAMPLE_TOTAL - log.length,
    draft_steps: v1Draft.steps.length,
    draft_branches: v1Draft.branches.length,
    step_received: stepSupport(v1Draft, 'received'),
    step_check: stepSupport(v1Draft, 'check'),
    step_issue_refund: stepSupport(v1Draft, 'issueRefund'),
    step_done: stepSupport(v1Draft, 'done'),
    branch_finance_rule: finance.text,
    branch_finance_support: finance.support,
    branch_legal_rule: legal.text,
    branch_legal_support: legal.support,
    exception_rework: of(rework.cases, mined.N),
    outlier_cases: of(mined.outliers.length, mined.N),
    sop_sentences: sentences,
    sop_practised_not_written: g.practisedNotWritten.length,
    sop_written_never_practised: g.writtenNeverPractised.length,
    sop_written_never_practised_count: of(0, never.n),
    sop_couldnt_match: g.couldntMatch.length,
    sop_agrees: g.agrees.length,
    simulate_cases: checks.length,
    simulate_skip_legal: checks.filter((c) => c.deviationKeys.includes(skipLegal)).length,
    drift_alert: of(alert.k, alert.windowN),
    drift_threshold: of(DEFAULT_DRIFT.k, DEFAULT_DRIFT.n),
    conformance_after_simulate: of(rate.conforming, rate.checked),
    v2_cases: v2Draft.N,
    v2_finance_support: rule(v2Draft, 'financeApproval').support,
    v2_legal_owner_decides: v2Legal?.kind === 'owner-decides' ? stepSupport(v2Draft, 'legalCheck') : 'not owner-decides',
    signal_min_cases: MIN_CASES,
    signal_min_activities: MIN_ACTIVITIES,
  };
}

interface ExpectedFile {
  readonly groundTruth: string;
  readonly values: Record<string, string | number>;
}

const expectedFile = JSON.parse(readFileSync('docs/evidence/sample-expected.json', 'utf8')) as ExpectedFile;
const judges = readFileSync('JUDGES.md', 'utf8');

/** Rows of the "Expected numbers" table: `| what | \`key\` | value |`. */
function tableRows(md: string): Map<string, string> {
  const start = md.indexOf('## Expected numbers on the sample');
  const end = md.indexOf('\n## ', start + 1);
  const section = md.slice(start, end < 0 ? undefined : end);
  const rows = new Map<string, string>();
  for (const line of section.split('\n')) {
    const m = /^\|[^|]*\|\s*`([a-z0-9_]+)`\s*\|\s*([^|]+?)\s*\|\s*$/.exec(line);
    if (m?.[1] !== undefined && m[2] !== undefined) rows.set(m[1], m[2].replace(/\*\*/g, ''));
  }
  return rows;
}

describe('JUDGES.md expected numbers (M4-01)', () => {
  it('docs/evidence/sample-expected.json equals the numbers derived from the ground truth', async () => {
    const derived = await deriveExpected();
    // Regenerate after a deliberate ground-truth or domain change: TRODDEN_WRITE_EXPECTED=1 npx vitest run test/docs
    if (process.env.TRODDEN_WRITE_EXPECTED === '1') {
      writeFileSync('docs/evidence/sample-expected.json', `${JSON.stringify({ groundTruth: GROUND_TRUTH_ID, values: derived }, null, 2)}\n`);
      return;
    }
    expect(expectedFile.groundTruth).toBe(GROUND_TRUTH_ID);
    expect(expectedFile.values).toEqual(derived);
  });

  it('every row of the JUDGES.md table equals the JSON value for its key, and every key has a row', () => {
    const rows = tableRows(judges);
    expect([...rows.keys()].sort()).toEqual(Object.keys(expectedFile.values).sort());
    for (const [key, shown] of rows) expect(shown, key).toBe(String(expectedFile.values[key]));
  });

  it('has the sections in the ticket order', () => {
    const order = ['## Install', 'Version under test:', '## Ten-minute path', '## Expected numbers on the sample', '## The sample SOP', '## What you will not see, and why', '## Cleanup', '## Evidence'];
    const at = order.map((h) => judges.indexOf(h));
    expect(at.every((i) => i >= 0), JSON.stringify(at)).toBe(true);
    expect([...at].sort((a, b) => a - b)).toEqual(at);
  });

  it('quotes the sample SOP exactly as the product offers it', () => {
    for (const line of REFUND_SOP.split('\n')) expect(judges).toContain(line);
  });
});
