import { describe, expect, it } from 'vitest';
import { RUN_EVENTS, RUN_STATES, isTerminal, nextRunState, type RunEvent, type RunState } from './run';

/** Every legal transition; every other (state, event) pair must be rejected. */
const LEGAL: ReadonlyArray<readonly [RunState, RunEvent, RunState]> = [
  ['queued', 'start', 'collecting'],
  ['collecting', 'collected', 'mining'],
  ['mining', 'mined', 'labelling'],
  ['labelling', 'labelled', 'drafted'],
  ['queued', 'fail', 'failed'],
  ['collecting', 'fail', 'failed'],
  ['mining', 'fail', 'failed'],
  ['labelling', 'fail', 'failed'],
];

const ALL = RUN_STATES.flatMap((s) => RUN_EVENTS.map((e) => [s, e] as const));
const isLegal = (s: RunState, e: RunEvent): boolean => LEGAL.some(([ls, le]) => ls === s && le === e);
const ILLEGAL = ALL.filter(([s, e]) => !isLegal(s, e));

describe('nextRunState', () => {
  it.each(LEGAL)('%s --%s--> %s', (from, event, to) => {
    expect(nextRunState(from, event)).toEqual({ ok: true, state: to });
  });

  it.each(ILLEGAL)('rejects %s --%s-->', (from, event) => {
    expect(nextRunState(from, event)).toEqual({ ok: false, error: { code: 'illegal-transition', from, event } });
  });

  it('covers the whole state × event table', () => {
    expect(LEGAL.length + ILLEGAL.length).toBe(RUN_STATES.length * RUN_EVENTS.length);
    expect(ILLEGAL.length).toBe(22);
  });

  it('drafted and failed are terminal: nothing leaves them', () => {
    expect(RUN_STATES.filter(isTerminal)).toEqual(['drafted', 'failed']);
    for (const s of ['drafted', 'failed'] as const) {
      for (const e of RUN_EVENTS) expect(nextRunState(s, e).ok).toBe(false);
    }
  });
});
