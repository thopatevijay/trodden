import { describe, expect, it } from 'vitest';
import fixture from '../../../fixtures/mining/refund-actor-vs-field.json';
import type { Case } from '../history';
import { mine } from './index';
import { HOUR, MINUTE, casesFromJiraFixture, makeCase, repeat, shuffled, type JiraFixture, type StepSpec } from './testkit';

const jira = fixture as JiraFixture & { actorAccountId: string };

describe('mine() on the Jira-shaped fixture', () => {
  const r = mine(casesFromJiraFixture(jira));

  it('mines the refund process with its rework loop', () => {
    if (r.kind !== 'mined') throw new Error(r.kind);
    expect(r.N).toBe(32);
    expect(r.spine.map((st) => st.activityId)).toEqual(['status:10001', 'status:10002', 'status:10003', 'status:10004', 'status:10005']);
    expect(r.reworkLoops).toEqual([
      { from: 'status:10006', to: 'status:10002', cases: 4, evidenceKeys: ['20008', '20016', '20024', '20032'] },
    ]);
  });

  it('takes the team from the Team field, not the API actor that authored every change', () => {
    if (r.kind !== 'mined') throw new Error(r.kind);
    expect(r.spine.map((st) => st.team)).toEqual(['10300', '10300', '10301', '10301', '10301']);
    expect(JSON.stringify(r)).not.toContain(jira.actorAccountId);
  });

  it('renaming every status name (IDs unchanged) gives a deep-equal result', () => {
    const renamed = JSON.parse(JSON.stringify(jira), (key: string, value: unknown) =>
      key === 'toString' || key === 'fromString' || key === 'displayName' ? `renamed ${String(value)}` : value,
    ) as JiraFixture;
    expect(JSON.stringify(renamed)).not.toContain('"Finance review"');
    expect(mine(casesFromJiraFixture(renamed))).toEqual(r);
  });
});

/** A mixed log: two paths, a branch, quick flips, reopens and team changes. */
function mixedLog(): Case[] {
  const main: StepSpec[] = [{ s: '1', at: 0, team: '10300' }, { s: '2', at: HOUR }, { s: '3', at: 2 * HOUR, team: '10301' }, { s: '4', at: 3 * HOUR }];
  const flip: StepSpec[] = [{ s: '1', at: 0, team: '10300' }, { s: '2', at: HOUR }, { s: '5', at: HOUR + MINUTE }, { s: '2', at: HOUR + 2 * MINUTE }, { s: '3', at: 2 * HOUR }, { s: '4', at: 3 * HOUR }];
  return [
    ...repeat(1, 25, main),
    ...repeat(100, 8, ['1', '6', '3', '4']),
    ...repeat(200, 5, flip),
    ...repeat(300, 4, ['1', '2', '3', '2', '3', '4']),
    makeCase(400, ['1', '7', '4']),
    // Same-timestamp events.
    makeCase(401, [{ s: '1', at: 0 }, { s: '2', at: HOUR }, { s: '3', at: HOUR }, { s: '4', at: 2 * HOUR }]),
  ];
}

describe('determinism', () => {
  it('shuffling cases and events of the same log gives a deep-equal result (20 shuffles)', () => {
    const log = mixedLog();
    const expected = mine(log);
    expect(expected.kind).toBe('mined');
    for (let seed = 1; seed <= 20; seed++) {
      const scrambled = shuffled(log, seed).map((c, i) => ({ ...c, events: shuffled(c.events, seed * 100 + i) }));
      expect(mine(scrambled)).toEqual(expected);
    }
  });
});

describe('performance', () => {
  it('500 cases × 12 events mine in under 1 s', () => {
    const variants = [
      ['1', '2', '3', '4', '5', '6', '7', '8', '9', '10', '11', '12'],
      ['1', '2', '3', '13', '5', '6', '7', '8', '9', '10', '11', '12'],
      ['1', '2', '3', '4', '5', '6', '5', '6', '7', '8', '9', '12'],
    ];
    const log = Array.from({ length: 500 }, (_, i) => makeCase(10_000 + i, variants[i % 3] ?? []));
    expect(log.every((c) => c.events.length === 12)).toBe(true);
    const t0 = performance.now();
    const r = mine(log);
    const ms = performance.now() - t0;
    expect(r.kind).toBe('mined');
    expect(ms).toBeLessThan(1000);
  });
});
