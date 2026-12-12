import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { buildDraft } from '../../src/domain/discovery/draft';
import type { ProcedureId, RunId } from '../../src/domain/ids';
import { MINUTE, applyNoise, generateCases, generateLog, prng, truthActivities, type GroundTruth, type TraceEvent } from './generator';

const load = (name: string) => JSON.parse(readFileSync(`evals/discovery/ground-truths/${name}.json`, 'utf8')) as GroundTruth;
const refund = load('refund');
const access = load('access-request');
const activities = truthActivities(access);
const truth: TraceEvent[] = access.spine.map((activityId, i) => ({ activityId, at: i * 3_600_000 }));
const ids = (es: readonly TraceEvent[]) => es.map((e) => e.activityId);
const times = (es: readonly TraceEvent[]) => es.map((e) => e.at);

/** Runs one noise kind over many seeds and returns every (input, output) pair. */
function runs(kind: 'skip' | 'reorder' | 'standupBatch' | 'mislabel' | 'rework', p = 0.3): TraceEvent[][] {
  return Array.from({ length: 200 }, (_, seed) => applyNoise(truth, { [kind]: p }, prng(seed + 1), activities));
}

describe('generator', () => {
  it('p = 0 gives logs identical to the truth traces', () => {
    for (const t of [refund, access, load('vendor-onboarding'), load('contract-intake')]) {
      for (const c of generateCases(t, { cases: 50, seed: 3 })) expect(c.events).toEqual(c.truth);
    }
  });

  it('the same seed gives an identical log; another seed does not', () => {
    const noise = { skip: 0.1, reorder: 0.1, standupBatch: 0.1, mislabel: 0.1, rework: 0.1 };
    expect(generateLog(refund, { cases: 100, seed: 7, noise })).toEqual(generateLog(refund, { cases: 100, seed: 7, noise }));
    expect(generateLog(refund, { cases: 100, seed: 8, noise })).not.toEqual(generateLog(refund, { cases: 100, seed: 7, noise }));
  });

  it('truth paths follow the truth rules on each case’s attributes', () => {
    for (const c of generateCases(refund, { cases: 200, seed: 1 })) {
      const amount = c.attributes.customfield_10100 as number;
      expect(ids(c.truth).includes('status:10003')).toBe(amount > 500);
      expect(ids(c.truth).includes('status:10006')).toBe(c.attributes.customfield_10400 === 'enterprise');
    }
  });

  it('skip only drops non-start events (a subsequence, times untouched)', () => {
    const out = runs('skip');
    expect(out.some((o) => o.length < truth.length)).toBe(true);
    for (const o of out) {
      expect(o[0]).toEqual(truth[0]);
      let j = 0;
      for (const e of o) {
        while (j < truth.length && truth[j]?.at !== e.at) j++;
        expect(truth[j]).toEqual(e);
      }
    }
  });

  it('reorder only swaps adjacent non-start activities; times and the multiset stay', () => {
    const out = runs('reorder');
    expect(out.some((o) => ids(o).join() !== ids(truth).join())).toBe(true);
    for (const o of out) {
      expect(times(o)).toEqual(times(truth));
      expect([...ids(o)].sort()).toEqual([...ids(truth)].sort());
      expect(o[0]).toEqual(truth[0]);
      ids(o).forEach((a, i) => {
        if (a !== truth[i]?.activityId) expect([truth[i - 1]?.activityId, truth[i + 1]?.activityId]).toContain(a);
      });
    }
  });

  it('standupBatch only moves times: 2–4 consecutive events within ± 1 s of each other', () => {
    const out = runs('standupBatch');
    expect(out.some((o) => times(o).join() !== times(truth).join())).toBe(true);
    for (const o of out) {
      expect(ids(o)).toEqual(ids(truth));
      const moved = o.map((e, i) => e.at !== truth[i]?.at);
      expect(moved[0]).toBe(false);
      // Every moved event shares its batch (≥ 2 events) with a neighbour within ± 1 s of the same time.
      o.forEach((e, i) => {
        if (!moved[i]) return;
        const near = [o[i - 1], o[i + 1]].some((n) => n !== undefined && Math.abs(n.at - e.at) <= 2_000);
        expect(near).toBe(true);
      });
    }
  });

  it('mislabel only replaces activities with other activities of the same procedure', () => {
    const out = runs('mislabel');
    expect(out.some((o) => ids(o).join() !== ids(truth).join())).toBe(true);
    for (const o of out) {
      expect(times(o)).toEqual(times(truth));
      for (const e of o) expect(activities).toContain(e.activityId);
    }
  });

  it('rework only inserts a flip within 5 min or a reopen; the truth stays a subsequence', () => {
    const out = runs('rework');
    expect(out.some((o) => o.length > truth.length)).toBe(true);
    for (const o of out) {
      const kept = o.filter((e) => truth.some((t) => t.at === e.at && t.activityId === e.activityId));
      expect(kept).toEqual(truth);
      for (const e of o) expect(activities).toContain(e.activityId);
      const inserted = o.filter((e) => !kept.includes(e));
      for (const e of inserted) {
        const base = [...truth].reverse().find((t) => t.at < e.at) as TraceEvent;
        expect(e.at - base.at).toBeLessThanOrEqual(40 * MINUTE);
      }
    }
  });

  it('a 29-case generated log returns not-enough-signal', () => {
    const d = buildDraft(generateLog(refund, { cases: 29, seed: 1 }), { runId: 'r' as RunId, procedureId: 'p' as ProcedureId });
    expect(d).toMatchObject({ kind: 'not-enough-signal', cases: 29 });
  });
});
