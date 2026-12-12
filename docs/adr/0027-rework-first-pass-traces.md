# 0027. Rework collapses into first-pass traces: one step per activity

Status: accepted (2026-12-12, M2-01)

## Context

[ADR-0007](0007-discovery-algorithm.md) says that quick flips are merged and that reopens collapse into rework loops, but it does not say what a case's trace is once an activity repeats. M1-02 derives a step's key from its activity ID (`stepKey(activityId)`), so a repeated activity cannot become a second step without a new key scheme. Versions (M2-08) and replay (M3-03) key on the step key.

## Decision

Mining (`src/domain/mining`) reduces each case to its **first-pass trace**: each activity in the order of its first occurrence, appearing once.

- Repeating the same activity twice in a row is a no-op.
- **Quick flip.** A→B→A merges into A when the time spent in B is at most the flip window (default 10 min, a `mine()` option). Flips chain: A→B→A→C→A within the window gives A.
- **Reopen.** A return to an activity that comes earlier in the first-pass trace than the current activity records a `ReworkLoop {from: current, to: earlier}` on the earlier step, counted in distinct cases with evidence keys. Moving forward again during rework is not a loop, and it creates no step. A new activity met during rework is appended to the trace.
- **Team.** A step's team is the most common team field value over each case's first-pass event of that activity. Ties break alphabetically.

So a procedure has **one step per activity**, and `key = stepKey(activityId)` stays stable across runs.

## Alternatives rejected

- **Occurrence-indexed steps** (`status:3#2`). These would make rework look like new steps, inflate the draft, and break replay keys whenever the rework count changes.
- **Dropping rework entirely.** That hides real behaviour the owner should see.

## Consequences

A process whose genuine design visits the same status twice (for example "Review" before and after "Build") shows the second visit as a rework loop, not as a step. Owners see it on the loop list. If this turns out to matter, a later ADR can introduce occurrence keys.
