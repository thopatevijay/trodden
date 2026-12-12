import { describe, expect, it } from 'vitest';
import { validateStep } from '../invariants';
import { mine } from './index';
import { HOUR, repeat, type StepSpec } from './testkit';

const s = (id: string) => `status:${id}`;
const linear = ['1', '2', '3', '4', '5'];

describe('spine', () => {
  it('a 5-activity linear process with 40 cases gives a 5-step spine, each n = 40 of N = 40 with 40 evidence keys', () => {
    const r = mine(repeat(1001, 40, linear));
    if (r.kind !== 'mined') throw new Error(r.kind);
    expect(r.spine).toHaveLength(5);
    expect(r.spine.map((st) => st.key)).toEqual(linear.map(s));
    for (const step of r.spine) {
      expect(step.support).toEqual({ n: 40, N: 40 });
      expect(step.evidenceKeys).toHaveLength(40);
      expect(new Set(step.evidenceKeys).size).toBe(40);
      // The M1-02 invariants hold on every mined step (a draft step plus empty labels).
      expect(validateStep({ ...step, label: { deterministic: null, llm: null } }, 40)).toEqual([]);
    }
    expect(r.edges).toHaveLength(6);
    expect(r.filteredEdges).toEqual([]);
    expect(r.outliers).toEqual([]);
    expect(r.branchCandidates).toEqual([]);
  });

  it('keys are stable across runs and derived from the activity ID', () => {
    const a = mine(repeat(1, 30, linear));
    const b = mine(repeat(500, 30, linear));
    if (a.kind !== 'mined' || b.kind !== 'mined') throw new Error('unexpected');
    expect(a.spine.map((st) => st.key)).toEqual(b.spine.map((st) => st.key));
  });

  it('branch candidates carry the kept in-edges and the cases that took them', () => {
    const r = mine([...repeat(1, 30, ['1', '2', '4']), ...repeat(100, 10, ['1', '3', '4'])]);
    if (r.kind !== 'mined') throw new Error(r.kind);
    expect(r.spine.map((st) => st.activityId)).toEqual([s('1'), s('2'), s('4')]);
    expect(r.branchCandidates).toHaveLength(1);
    const [b] = r.branchCandidates;
    expect(b?.step).toMatchObject({ activityId: s('3'), support: { n: 10, N: 40 } });
    expect(b?.inEdges).toEqual([{ from: s('1'), to: s('3'), cases: 10, evidenceKeys: b?.step.evidenceKeys }]);
  });

  it('with no variant over kept edges it returns no-dominant-path, never a guessed spine', () => {
    // 40 unique variants: every edge into the middle step is seen in one case and is dropped.
    const log = Array.from({ length: 40 }, (_, i) => repeat(i + 1, 1, ['1', String(100 + i), '2'])).flat();
    const r = mine(log);
    expect(r.kind).toBe('no-dominant-path');
    expect(r).not.toHaveProperty('spine');
    if (r.kind === 'no-dominant-path') expect(r.variants).toHaveLength(40);
  });
});

describe('team', () => {
  const steps = (team1: string, team2: string): StepSpec[] => [
    { s: '1', at: 0, team: team1 },
    { s: '2', at: HOUR, team: team2 },
    { s: '3', at: 2 * HOUR },
  ];

  it('is the most common team field value on the step, kept until the field changes', () => {
    const r = mine([...repeat(1, 20, steps('10300', '10301')), ...repeat(100, 12, steps('10300', '10302'))]);
    if (r.kind !== 'mined') throw new Error(r.kind);
    expect(r.spine.map((st) => st.team)).toEqual(['10300', '10301', '10301']);
  });

  it('ties break alphabetically, and no value gives null', () => {
    const r = mine([...repeat(1, 15, steps('b', 'x')), ...repeat(100, 15, steps('a', 'x'))]);
    if (r.kind !== 'mined') throw new Error(r.kind);
    expect(r.spine[0]?.team).toBe('a');
    const none = mine(repeat(1, 30, ['1', '2', '3']));
    if (none.kind !== 'mined') throw new Error(none.kind);
    expect(none.spine.every((st) => st.team === null)).toBe(true);
  });
});
