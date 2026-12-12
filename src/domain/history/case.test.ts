import { describe, expect, it } from 'vitest';
import type { FieldId, IssueId, IssueTypeId, ProjectId } from '../ids';
import { buildCase, type BuildCaseInput, type ChangeRecord } from './case';

const TEAM = 'customfield_10050' as FieldId;
const PRIORITY = 'priority' as FieldId;
const status = 'status' as FieldId;

const change = (at: number, changeId: string, fieldId: FieldId, toId: string | null): ChangeRecord => ({
  at,
  fieldId,
  toId,
  changeId,
});

const changes: ChangeRecord[] = [
  change(1_000, '100', status, '1'), // creation: Open
  change(1_000, '100', TEAM, '10300'), // creation: Support team
  change(2_000, '101', status, '3'), // In Progress
  change(3_000, '102', TEAM, '10301'), // handed to Finance
  change(3_000, '102', status, '10010'), // Approval, same history as the hand-off
  change(3_000, '103', PRIORITY, '2'), // same instant, later history
  change(4_000, '104', PRIORITY, null), // cleared: no activity
  change(5_000, '105', status, '10011'), // Done
];

const input = (cs: readonly ChangeRecord[], teamFieldId: FieldId | null = TEAM): BuildCaseInput => ({
  issueId: '20001' as IssueId,
  projectId: '10000' as ProjectId,
  issueTypeId: '10002' as IssueTypeId,
  resolvedAt: 5_000,
  attributes: { [TEAM]: '10301', [PRIORITY]: null },
  changes: cs,
  teamFieldId,
});

/** Deterministic Fisher–Yates shuffle (mulberry32), so a failure is reproducible. */
function shuffled<T>(items: readonly T[], seed: number): T[] {
  let s = seed;
  const rand = (): number => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [out[i], out[j]] = [out[j] as T, out[i] as T];
  }
  return out;
}

describe('buildCase', () => {
  it('orders events by time, then change ID, with seq and the team from the field', () => {
    const c = buildCase(input(changes));
    expect(c.events).toEqual([
      { activityId: 'status:1', at: 1_000, team: '10300', source: 'status', seq: 0 },
      { activityId: 'status:3', at: 2_000, team: '10300', source: 'status', seq: 1 },
      { activityId: 'status:10010', at: 3_000, team: '10301', source: 'status', seq: 2 },
      { activityId: 'field:priority:2', at: 3_000, team: '10301', source: 'field', seq: 3 },
      { activityId: 'status:10011', at: 5_000, team: '10301', source: 'status', seq: 4 },
    ]);
    expect(c).toMatchObject({ issueId: '20001', projectId: '10000', issueTypeId: '10002', resolvedAt: 5_000 });
  });

  it('same input, shuffled, gives identical output (out-of-order and same-timestamp changes)', () => {
    const expected = buildCase(input(changes));
    for (let seed = 1; seed <= 200; seed++) {
      expect(buildCase(input(shuffled(changes, seed)))).toEqual(expected);
    }
  });

  it('orders same-timestamp changes by change ID numerically, not as text', () => {
    const cs = [change(1_000, '10', status, '2'), change(1_000, '9', status, '1')];
    expect(buildCase(input(cs)).events.map((e) => e.activityId)).toEqual(['status:1', 'status:2']);
  });

  it('applies a team change in the same history to that history’s status change', () => {
    const cs = [change(1_000, '7', status, '5'), change(1_000, '7', TEAM, '10301')];
    expect(buildCase(input(cs)).events[0]?.team).toBe('10301');
  });

  it('has no team when no team field is configured, and the team field is then an activity', () => {
    const c = buildCase(input(changes, null));
    expect(c.events.every((e) => e.team === null)).toBe(true);
    expect(c.events.map((e) => e.activityId)).toContain('field:customfield_10050:10300');
  });

  it('drops records that are not ID-shaped or have no valid time, without throwing', () => {
    const cs = [
      change(1_000, '1', status, 'In Progress'),
      change(Number.NaN, '2', status, '3'),
      change(2_000, '3', PRIORITY, 'High'),
      change(3_000, '4', status, '4'),
    ];
    expect(buildCase(input(cs)).events.map((e) => [e.activityId, e.seq])).toEqual([['status:4', 0]]);
  });

  it('a team cleared to null gives later events no team', () => {
    const cs = [change(1_000, '1', TEAM, '10300'), change(2_000, '2', TEAM, null), change(3_000, '3', status, '3')];
    expect(buildCase(input(cs)).events[0]?.team).toBeNull();
  });

  it('does not mutate its input', () => {
    const cs = shuffled(changes, 7);
    const before = [...cs];
    buildCase(input(cs));
    expect(cs).toEqual(before);
  });
});
