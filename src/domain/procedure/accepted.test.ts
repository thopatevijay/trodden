import { describe, expect, it } from 'vitest';
import recorded from '../../../fixtures/runs/TRODJR-run-result.json';
import type { Draft, StepKey } from '../draft';
import type { IssueId } from '../ids';
import type { StoredSuggestion, SuggestionSource } from '../suggestions/validate';
import { acceptedActivities, diffAccepted, type AcceptedActivity, type ItemDecision } from './accepted';
import { buildVersionSteps } from './version';

const src = (issueId: string, commentId: string): SuggestionSource => ({ issueId: issueId as IssueId, commentId, start: 0, end: 20 });
const STORED: StoredSuggestion[] = [
  { label: "Review the account's prior refunds", afterStepKey: 'status:10033' as StepKey, sources: [src('101', 'c1'), src('101', 'c2'), src('102', 'c3')] },
  { label: 'Refund immediately, no approval', afterStepKey: 'status:10033' as StepKey, sources: [src('103', 'c4')] },
  { label: 'Call the customer', afterStepKey: 'status:3' as StepKey, sources: [src('104', 'c5')] },
];
const KEYS = new Set(['status:10032', 'status:10033', 'status:3', 'status:10002']);
const accept = (quote: string | null = 'checked prior refunds first', sources: SuggestionSource[] | null = null): ItemDecision => ({ action: 'accept', quote, sources });

describe('acceptedActivities (ADR-0032)', () => {
  it('carries only items whose latest decision is accept; reject, undo and pending are never carried', () => {
    const decisions = new Map<number, ItemDecision>([
      [0, accept()],
      [1, { action: 'reject', quote: null, sources: null }],
    ]);
    expect(acceptedActivities(STORED, decisions, KEYS)).toEqual([
      { label: "Review the account's prior refunds", afterStepKey: 'status:10033', quote: 'checked prior refunds first', sources: STORED[0]?.sources, cases: 2 },
    ]);
    expect(acceptedActivities(STORED, new Map([[0, { action: 'undo', quote: null, sources: null }]]), KEYS)).toEqual([]);
  });

  it('the count is the distinct cases of the sources stored with the acceptance, never a model number', () => {
    const [a] = acceptedActivities(STORED, new Map([[0, accept('q', [src('201', 'x'), src('202', 'y'), src('201', 'z')])]]), KEYS);
    expect(a?.cases).toBe(2);
    expect(a?.sources.map((s) => s.issueId)).toEqual(['201', '202', '201']);
  });

  it('drops an item anchored on a step outside the version, a quote missing or over 280 characters, and an invalid label', () => {
    expect(acceptedActivities(STORED, new Map([[2, accept()]]), new Set(['status:10033']))).toEqual([]);
    expect(acceptedActivities(STORED, new Map([[0, accept(null)]]), KEYS)).toEqual([]);
    expect(acceptedActivities(STORED, new Map([[0, accept('x'.repeat(281))]]), KEYS)).toEqual([]);
    expect(acceptedActivities([{ ...STORED[0], label: 'a\nb' } as StoredSuggestion], new Map([[0, accept()]]), KEYS)).toEqual([]);
    expect(acceptedActivities(STORED, new Map([[0, accept('x'.repeat(280))]]), KEYS)).toHaveLength(1);
  });

  it('keeps IDs and offsets only: no comment text besides the accepted quote', () => {
    const [a] = acceptedActivities(STORED, new Map([[0, accept('the quote', [{ ...src('101', 'c1'), text: 'raw comment' } as SuggestionSource])]]), KEYS);
    expect(a?.sources).toEqual([src('101', 'c1')]);
  });
});

const DRAFT = (recorded as unknown as { draft: Draft }).draft;
const activity = (label: string, afterStepKey = 'status:10033'): AcceptedActivity => ({ label, afterStepKey: afterStepKey as StepKey, quote: 'q', sources: [src('101', 'c1')], cases: 1 });

describe('buildVersionSteps with accepted activities (ADR-0032)', () => {
  const noEdits = { wording: {}, rejected: [] };

  it('evidence-backed steps, branches, rejected and the graph are identical with or without accepted activities', () => {
    const plain = buildVersionSteps(DRAFT, noEdits);
    const withAccepted = buildVersionSteps(DRAFT, noEdits, [], [activity('Review prior refunds')]);
    if (!plain.ok || !withAccepted.ok) throw new Error('build failed');
    const { accepted, ...rest } = withAccepted.steps;
    expect(rest).toEqual(plain.steps);
    expect(accepted).toEqual([activity('Review prior refunds')]);
    expect(withAccepted.steps.steps.map((s) => [s.key, s.support.n, s.support.N])).toEqual(plain.steps.steps.map((s) => [s.key, s.support.n, s.support.N]));
  });

  it('no accepted activities (or only ones anchored on a left-out step) writes no field: the pre-ADR-0032 shape', () => {
    const none = buildVersionSteps(DRAFT, noEdits, [], []);
    const leftOut = buildVersionSteps(DRAFT, { wording: {}, rejected: ['status:3'] }, [], [activity('Call the customer', 'status:3')]);
    expect(none.ok && 'accepted' in none.steps).toBe(false);
    expect(leftOut.ok && 'accepted' in leftOut.steps).toBe(false);
  });
});

describe('diffAccepted', () => {
  it('lists added then removed activities by anchor step and label; old versions without the field diff as empty', () => {
    expect(diffAccepted(undefined, undefined)).toEqual([]);
    expect(diffAccepted([activity('A'), activity('B')], [activity('B'), activity('C', 'status:3')])).toEqual([
      { kind: 'added', afterStepKey: 'status:3', label: 'C', cases: 1 },
      { kind: 'removed', afterStepKey: 'status:10033', label: 'A', cases: 1 },
    ]);
    expect(diffAccepted(undefined, [activity('A')])).toEqual([{ kind: 'added', afterStepKey: 'status:10033', label: 'A', cases: 1 }]);
  });
});
