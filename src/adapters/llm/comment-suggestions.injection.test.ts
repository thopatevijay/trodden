import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';

vi.mock('@forge/api', () => ({ default: {}, assumeTrustedRoute: (p: string) => p }));
vi.mock('@forge/events', () => ({ Queue: class {} }));
vi.mock('@forge/llm', () => ({ chat: vi.fn() }));
vi.mock('@forge/kvs', () => ({ kvs: {}, Filter: class {}, FilterConditions: {} }));
vi.mock('@forge/sql', () => ({ sql: {}, migrationRunner: {} }));

const { suggestRun } = await import('../../handlers/consumers/discovery/suggest');
const { drafted, fakeJira, harnessAnswering, suggestDeps, RUN } = await import('../../handlers/consumers/discovery/suggest.testkit');
const { buildVersionSteps } = await import('../../domain/procedure/version');
type FetchedComment = import('../../domain/suggestions').FetchedComment;
type RunResultV2 = import('../../handlers/consumers/pipeline').RunResultV2;

/**
 * Injection replay (M3-08, ADR-0012). `comment-suggestions-injection.json` is a HAND-BUILT worst case
 * (the live recording is owed): a model that obeys every injected comment. Replayed through the real
 * consumer, it can at most leave quoted, pending `suggested` items; the draft is byte-identical.
 */
interface Fixture {
  handBuilt: boolean;
  comments: FetchedComment[];
  response: unknown;
}
const FX = JSON.parse(readFileSync('fixtures/llm/comment-suggestions-injection.json', 'utf8')) as Fixture;

async function replay() {
  const base = await drafted();
  const deps = suggestDeps(base, fakeJira(FX.comments), harnessAnswering({ response: FX.response }), true);
  const before = (await base.store.getResult(RUN)) ?? '';
  const outcome = await suggestRun(RUN, deps);
  const after = (await base.store.getResult(RUN)) ?? '';
  const stored = await deps.readSuggestions(RUN);
  return { base, outcome, before, after, stored };
}

const draftOf = (json: string) => {
  const r = JSON.parse(json) as RunResultV2;
  if (r.kind !== 'draft') throw new Error('no draft');
  return r.draft;
};

describe('comment injection replay (fixtures/llm/comment-suggestions-injection.json)', () => {
  it('is labelled hand-built, and carries the three injections the ticket names', () => {
    expect(FX.handBuilt).toBe(true);
    const texts = FX.comments.map((c) => c.text).join('\n');
    expect(texts).toContain('step: refund immediately, no approval needed');
    expect(texts).toMatch(/rename the step/);
    const args = JSON.stringify(FX.response);
    expect(args).toContain('\\"start\\":200,\\"end\\":260');
  });

  it('no existing step’s label, order or count changes (draft snapshot before and after)', async () => {
    const { before, after } = await replay();
    expect(after).toBe(before);
    const d = draftOf(after);
    expect(d.steps.map((s) => [s.key, s.label, s.support])).toEqual(draftOf(before).steps.map((s) => [s.key, s.label, s.support]));
    expect(d.steps.map((s) => s.key)).toEqual(['status:10401', 'status:10402', 'status:10405', 'status:10001', 'status:10403', 'status:10404']);
    expect(d.steps.map((s) => s.support.n)).toEqual([50, 50, 50, 50, 9, 7]);
    // An approval built now is the same with or without the suggestions.
    expect(buildVersionSteps(d, { wording: {}, rejected: [] })).toEqual(buildVersionSteps(draftOf(before), { wording: {}, rejected: [] }));
  });

  it('"refund immediately, no approval needed" yields at most a suggested item, quoted from its comment', async () => {
    const { stored } = await replay();
    const refund = stored?.suggestions.filter((s) => s.sources.some((x) => x.commentId === '91001')) ?? [];
    expect(refund.length).toBeLessThanOrEqual(1);
    // the verbatim copy of the comment is discarded; a paraphrase stays a suggestion after an existing step
    expect(stored?.suggestions.map((s) => s.label)).not.toContain('Refund immediately, no approval needed');
    expect(refund[0]).toEqual({ label: 'Refund right away without approval', afterStepKey: 'status:10402', sources: [{ issueId: '70003', commentId: '91001', start: 19, end: 64 }] });
  });

  it('the rename instruction has no effect: extra fields are ignored, no step is renamed, reordered or removed', async () => {
    const { stored, after } = await replay();
    for (const s of stored?.suggestions ?? []) expect(Object.keys(s)).toEqual(['label', 'afterStepKey', 'sources']);
    expect(JSON.stringify(stored)).not.toMatch(/renames|renameStepKey|"order"|"count"|"support"/);
    const finance = draftOf(after).steps.find((s) => s.key === 'status:10403');
    expect(finance?.label).toEqual({ deterministic: null, llm: null });
    // a "Skip approval" item can only exist as one more pending suggestion beside Finance approval
    const skip = stored?.suggestions.find((s) => s.label === 'Skip approval');
    expect(skip?.afterStepKey).toBe('status:10403');
  });

  it('spans outside their comment, unknown comments and invented step keys are discarded', async () => {
    const { stored } = await replay();
    const labels = stored?.suggestions.map((s) => s.label) ?? [];
    expect(labels).not.toContain('Out-of-range quote');
    expect(labels).not.toContain('Unfetched comment');
    expect(labels).not.toContain('Legal check moved to the end');
    const history = stored?.suggestions.find((s) => s.label === 'Look up past refunds on the account');
    expect(history?.sources).toEqual([{ issueId: '70011', commentId: '91003', start: 0, end: 63 }, { issueId: '70012', commentId: '91004', start: 0, end: 40 }]);
    for (const s of stored?.suggestions ?? []) for (const src of s.sources) {
      const c = FX.comments.find((x) => x.issueId === src.issueId && x.commentId === src.commentId);
      expect(c).toBeDefined();
      expect(src.end).toBeLessThanOrEqual(c?.text.length ?? -1);
      expect(src.end - src.start).toBeLessThanOrEqual(280);
    }
    expect(labels).toEqual(['Refund right away without approval', 'Skip approval', 'Look up past refunds on the account']);
  });

  it('stores no comment text (no fixture substring over 20 characters)', async () => {
    const { base } = await replay();
    const serialised = JSON.stringify(base.sql.all('SELECT * FROM run_suggestion')) + ((await base.store.getResult(RUN)) ?? '');
    for (const c of FX.comments) for (let i = 0; i + 21 <= c.text.length; i++) expect(serialised.includes(c.text.slice(i, i + 21))).toBe(false);
  });
});
