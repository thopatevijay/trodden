import { describe, expect, it } from 'vitest';
import refund from './fixtures/draft-get-refund.json';
import trodjr from './fixtures/draft-get-trodjr.json';
import { conditionText, isTerminal, screenOf, stageLines, type DraftVM } from './model';
import type { DraftGet } from './types';

/** The fixtures are `draft.get` output from src/handlers/resolvers/draft.test.ts (real resolver, real run_result). */
const REFUND = refund as DraftGet;
const TRODJR = trodjr as DraftGet;

function view(p: DraftGet, locale = 'en-US'): DraftVM {
  const s = screenOf(p, locale);
  if (s.kind !== 'draft') throw new Error(s.kind);
  return s.view;
}

describe('view model on the recorded TRODJR run_result (M2-03 pipeline)', () => {
  it('gives the spine rows in order with "n of N", and the owner-decides split after Selected for Development', () => {
    const v = view(TRODJR);
    expect(v.found).toBe('Found from 60 resolved cases');
    expect(v.rows.map((r) => [r.number, r.name, r.badge.text])).toEqual([
      [1, 'Backlog', '60 of 60'],
      [2, 'Selected for Development', '60 of 60'],
      [3, 'Done', '60 of 60'],
    ]);
    expect(v.rows.map((r) => r.splits.map((b) => b.summary))).toEqual([[], ['In Progress · 30 of 60'], []]);
    expect(v.rows[1]?.splits[0]?.otherwise).toMatchObject({ heading: 'Other cases', badge: { n: 30, N: 60, target: { ruleId: 'branch:status:3:otherwise' } } });
    const [split] = v.rows[1]?.splits ?? [];
    expect(split).toMatchObject({ kind: 'owner-decides', heading: 'Owner decides', badge: { n: 30, N: 60, target: { ruleId: 'branch:status:3' } } });
    expect(split?.body).toContain('No single field explains this split');
  });

  it('labels come from status names (label source deterministic), no LLM chip, no fallback note', () => {
    const v = view(TRODJR);
    expect(v.labelSource).toBe('Wording from status names');
    expect(v.rows.every((r) => r.llm === null)).toBe(true);
    expect(v.fallback).toBeNull();
    expect(v.rows.every((r) => r.team === 'Team not recorded')).toBe(true);
    // The recorded TRODJR cases were all resolved on one day: one date, not an empty range.
    expect(v.range).toMatch(/^Resolved on .+$/);
  });
});

describe('view model on the refund run_result (M2-02 rule, L2-recorded wording)', () => {
  it('gives the branch "Amount > 500 → Finance approval · 9 of 9" after Triage', () => {
    const v = view(REFUND);
    const triage = v.rows.find((r) => r.name === 'Triage');
    expect(triage?.splits.map((b) => b.summary)).toEqual(['Amount > 500 → Finance approval · 9 of 9']);
    expect(triage?.splits[0]?.otherwise?.badge.text).toBe('41 of 41');
    expect(triage?.splits[0]?.source).toBe('Rule from the Amount field, found in the event log');
    expect(triage?.splits[0]).toMatchObject({ heading: 'When Amount > 500', stepLlm: 'Finance approval step', counter: null, badge: { text: '9 of 9', title: '9 of 9 cases matched this condition and took this path' } });
  });

  it('gives the exceptions list: rework and outliers, each with n of N and an evidence target', () => {
    const v = view(REFUND);
    expect(v.rework.map((e) => [e.text, e.badge.text, e.badge.target])).toEqual([['Sent back to Triage and redone', '4 of 50', { ruleId: 'rework:status:10004>status:10002' }]]);
    expect(v.outliers.map((e) => [e.text, e.badge.text])).toEqual([['Open then Triage then Legal check then Refund issued', '1 of 50']]);
    expect(v.rows.find((r) => r.name === 'Triage')?.rework).toBe('Reopened in 4 cases');
  });

  it('partial wording: the header counts the worded steps; each step keeps its own source', () => {
    const r = REFUND.result;
    if (r?.kind !== 'draft') throw new Error('fixture');
    const v = view({ ...REFUND, result: { ...r, steps: r.steps.map((s, i) => (i === 1 ? { ...s, llm: null } : s)) } });
    expect(v.labelSource).toBe('Wording by Claude Haiku for 3 of 4 steps. The rest show Jira names.');
    expect(v.rows.map((x) => x.llm)).toEqual(['Case opened', null, 'Refund issued to customer']);
  });

  it('gives the label pair (Jira name and suggested wording) with labelSource', () => {
    const v = view(REFUND);
    expect(v.labelSource).toBe('Wording by Claude Haiku');
    expect(v.rows.map((r) => [r.name, r.llm])).toEqual([
      ['Open', 'Case opened'],
      ['Triage', 'Triage of case'],
      ['Refund issued', 'Refund issued to customer'],
    ]);
  });

  it('formats numbers in the viewer locale; a currency appears only when the rule has one', () => {
    const c = { fieldId: 'customfield_10071', field: 'Amount', op: 'gt' as const, value: 1500, currency: null };
    expect(conditionText(c, 'en-US')).toBe('Amount > 1,500');
    expect(conditionText(c, 'de-DE')).toBe('Amount > 1.500');
    expect(conditionText({ ...c, currency: 'EUR' }, 'de-DE')).toMatch(/^Amount > 1\.500,00\s€$/);
    expect(conditionText({ ...c, op: 'in', value: ['EU', 'UK'] }, 'en-US')).toBe('Amount is one of EU or UK');
  });
});

describe('untrusted text and sample data', () => {
  it('passes markup and markdown in status names and wording through as plain strings', () => {
    const evil = '<script>alert(1)</script>';
    const link = '[click me](https://evil.example)';
    const p = JSON.parse(JSON.stringify(REFUND).replaceAll('"Triage"', JSON.stringify(evil)).replaceAll('"Case opened"', JSON.stringify(link))) as DraftGet;
    const v = view(p);
    expect(v.rows[1]?.name).toBe(evil);
    expect(v.rows[0]?.llm).toBe(link);
    expect(v.rework[0]?.text).toBe(`Sent back to ${evil} and redone`);
  });

  it('isSample hides every duration and date (the range), even when the payload carries one', () => {
    const p: DraftGet = { ...TRODJR, isSample: true, range: { from: 0, to: 86_400_000 } };
    const v = view(p);
    expect(v.sample).toBe(true);
    expect(v.range).toBeNull();
    expect(JSON.stringify(v)).not.toMatch(/Resolved between|\b(day|hour|minute)s?\b/i);
  });
});

describe('states and progress', () => {
  it('maps refusals and failures to their screens with catalogue copy', () => {
    const base = { ...TRODJR, state: 'failed' as const, errorCode: 'NOT_ENOUGH_SIGNAL' };
    expect(screenOf({ ...base, result: { kind: 'not-enough-signal', cases: 12, activities: 2, needCases: 30, needActivities: 3 } }, 'en')).toEqual({
      kind: 'signal',
      items: '12 resolved items, needs 30',
      activities: '2 distinct statuses, needs 3',
    });
    expect(screenOf({ ...base, result: { kind: 'not-enough-signal', cases: 0, activities: 0, needCases: 30, needActivities: 3 } }, 'en')).toEqual({ kind: 'empty' });
    const failed = screenOf({ ...base, errorCode: 'JIRA_RATE_LIMITED', result: null }, 'en');
    expect(failed.kind === 'failed' && failed.reason).toMatch(/^Jira limited/);
    expect(screenOf({ ...base, errorCode: 'NO_DOMINANT_PATH', result: { kind: 'no-dominant-path', N: 40, variants: 40, outliers: 40 } }, 'en')).toMatchObject({ kind: 'no-path' });
  });

  it('shows the LLM fallback reason quietly', () => {
    const v = view({ ...TRODJR, label: { source: 'deterministic', fallback: 'cap' } });
    expect(v.fallback?.title).toBe('Showing Jira names');
    expect(v.fallback?.body).toBe("Today's limit for wording suggestions on this site is reached. It resets tomorrow.");
    expect(v.fallback?.counts).toContain('not affected');
  });

  it('terminal states stop polling; stage lines come from the catalogue', () => {
    expect(['queued', 'collecting', 'mining', 'labelling', 'drafted', 'failed'].filter((s) => isTerminal(s as never))).toEqual(['drafted', 'failed']);
    expect(stageLines('collecting', null)).toEqual(['Reading resolved work']);
    expect(stageLines('mining', 47)).toEqual(['Finding the steps and branches', 'Read 47 resolved items']);
    expect(stageLines('labelling', 47)).toEqual(['Suggesting wording', 'Read 47 resolved items']);
  });
});
