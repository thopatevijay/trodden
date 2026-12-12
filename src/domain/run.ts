/**
 * Discovery run lifecycle (docs/architecture.md §2):
 * `queued → collecting → mining → labelling → drafted | failed`. Any non-terminal state can fail;
 * `drafted` and `failed` are terminal.
 */

export const RUN_STATES = ['queued', 'collecting', 'mining', 'labelling', 'drafted', 'failed'] as const;
export type RunState = (typeof RUN_STATES)[number];

export const RUN_EVENTS = ['start', 'collected', 'mined', 'labelled', 'fail'] as const;
export type RunEvent = (typeof RUN_EVENTS)[number];

export type RunTransition =
  | { readonly ok: true; readonly state: RunState }
  | { readonly ok: false; readonly error: { readonly code: 'illegal-transition'; readonly from: RunState; readonly event: RunEvent } };

const FORWARD: Readonly<Partial<Record<RunState, readonly [RunEvent, RunState]>>> = {
  queued: ['start', 'collecting'],
  collecting: ['collected', 'mining'],
  mining: ['mined', 'labelling'],
  labelling: ['labelled', 'drafted'],
};

export function isTerminal(state: RunState): boolean {
  return state === 'drafted' || state === 'failed';
}

/** The state after `event`, or an `illegal-transition` error; never throws. */
export function nextRunState(state: RunState, event: RunEvent): RunTransition {
  if (event === 'fail' && !isTerminal(state)) return { ok: true, state: 'failed' };
  const forward = FORWARD[state];
  if (forward !== undefined && forward[0] === event) return { ok: true, state: forward[1] };
  return { ok: false, error: { code: 'illegal-transition', from: state, event } };
}
