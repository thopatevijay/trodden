---
title: "M2-01 · Mining: transition graph, frequency filter, spine, rework collapse, variants, outliers, \"not enough signal\""
milestone: "M2 · Core Loop"
labels: ["backend", "critical"]
blocked_by: ["M1-02"]
estimate: "6h"
resources: []
needs: ["P-01"]
---

## Context

"Every step carries its evidence count" is the product. Judges score it under **Technological
Implementation** and **Innovation**, and the draft review screen (M2-07) shows only what this module
computes. [ADR-0007](../../docs/adr/0007-discovery-algorithm.md) fixes the algorithm: a
directly-follows graph per project × issue type, an edge frequency filter, a dominant-path spine,
rework collapsed, and outliers shown rather than hidden. Studies of Jira process mining found that
heavier miners produce tangled models on small, noisy ticket logs.
[ADR-0008](../../docs/adr/0008-llm-for-wording-only.md): every step, branch and count comes from
here; the LLM never adds or removes structure. [ADR-0024](../../docs/adr/0024-stable-ids.md):
activities are keyed by status ID or field ID, never by name.
[ADR-0014](../../docs/adr/0014-evals.md) narrows the claim to work types with at least 30 resolved
items and at least 3 activities. Below that, the result is "not enough signal", never a guess.

This is pure domain code ([ADR-0001](../../docs/adr/0001-forge-modular-monolith.md)): no `@forge/*`,
no I/O. Input is the M1-02 `EventLog` (`Case {issueId, projectId, issueTypeId, resolvedAt,
attributes}`, `Event {activityId, at, team, source}`).

## Scope

`src/domain/mining/`:

1. `dfg.ts`: build the directly-follows graph from an `EventLog`. Nodes are `activityId`, plus
   synthetic `start` and `end`. Edge weight = **number of distinct cases** that contain the edge
   (not the number of occurrences). Every edge keeps its sorted `issueId[]`.
2. `rework.ts`: run before the DFG.
   - **Quick flips**: A→B→A within a window (default 10 min, a parameter) is merged into A.
   - **Reopens**: a later return to an earlier activity becomes a `ReworkLoop {from, to, cases,
     evidenceKeys}` on the earlier step. The trace keeps the first pass.
   - Rework never creates a new step.
3. `filter.ts`: drop edges whose case count is below `max(2, θ × outgoing cases of the source)`.
   θ defaults to 0.05 and is accepted only in 0.05–0.10 ([ADR-0007](../../docs/adr/0007-discovery-algorithm.md)).
   Dropped edges are returned too (`filteredEdges`), not discarded silently.
4. `spine.ts`: the dominant path is the most frequent collapsed variant that runs from `start` to
   `end` through filtered edges. Ties break on case count, then on the lexicographic order of
   activity IDs. Activities that are not on the spine but have filtered in-edges become
   **branch candidates**, with the cases that took them. M2-02 turns these into conditions or
   "owner decides".
5. `variants.ts`: the distinct collapsed traces, each with a case count and evidence keys, sorted by
   count descending, then by trace.
6. **Outliers**: cases whose variant has fewer than `max(2, 5% of N)` cases. They are returned with
   their issue IDs and are never dropped from N.
7. `signal.ts`: if there are fewer than 30 cases, or fewer than 3 distinct activities after
   collapse, return `{ kind: "not-enough-signal", cases, activities, needCases: 30, needActivities: 3 }`.
   No partial draft.
8. `index.ts`: `mine(log, options?): MiningResult`, typed in `src/domain/mining/types.ts`. A
   `DraftStep` is `{ key, activityId, team, support: { n, N }, evidenceKeys }`.
   - `key` is stable and derived from `activityId` (e.g. `act:<activityId>`), so re-running on the
     same log gives the same keys.
   - `team` is the most common value of the Team **field** on the events of that step, never the
     API actor (`CLAUDE.md`). Ties break alphabetically.
   - No labels. Names are resolved when read ([ADR-0024](../../docs/adr/0024-stable-ids.md)).
9. **Determinism**: the same log in any input order gives a deep-equal result. All collections are
   sorted.

Tests (`src/domain/mining/*.test.ts`) run on:
- the M0-03 recorded Jira fixtures (`fixtures/jira/`), converted with the M1-02 event-log builder
- small hand-built logs, one per rule

## Out of scope

- Branch conditions and decision rules (M2-02)
- Noisy-log generator and precision/recall evals (M2-05)
- Fetching from Jira, persistence and the queue (M2-03)
- Labels and wording (M2-06), and conformance replay (M3-03)

## Acceptance Criteria

- [ ] `mine()` on a hand-built log with a 5-activity linear process and 40 cases returns a 5-step
      spine, each step `support.n = 40, N = 40`, with 40 evidence keys
- [ ] An edge seen in 1 case, and an edge below θ of its source's outgoing cases, are both absent
      from the spine and listed in `filteredEdges` (one test per rule, with θ = 0.05 and 0.10)
- [ ] θ outside 0.05–0.10 throws a typed `MiningOptionsError`
- [ ] A→B→A within 10 minutes collapses to A; the same flip 2 hours apart does not. A reopen
      produces one `ReworkLoop` with its case count and no new step
- [ ] Variants are sorted and their counts sum to N. A variant below `max(2, 5% N)` is reported as an
      outlier with its issue IDs, and N is unchanged
- [ ] 29 cases → `not-enough-signal` (cases = 29). 30 cases with only 2 distinct activities →
      `not-enough-signal` (activities = 2)
- [ ] The team is taken from the Team field. A fixture where the API actor differs from the field
      value returns the field value
- [ ] Renaming every status name in the fixture (IDs unchanged) gives a deep-equal result
- [ ] Shuffling cases and events of the same log gives a deep-equal result (property test over 20
      shuffles)
- [ ] 500 cases × 12 events mine in under 1 s in vitest (asserted with `performance.now()`)
- [ ] `grep` finds no `@forge/` or I/O import in `src/domain/mining` (landing check)
- [ ] `npm run typecheck`, `npm run lint` and `./scripts/landing-checks.sh --fast` pass

## Deliverables

- `src/domain/mining/{index,types,dfg,rework,filter,spine,variants,signal}.ts`
- `src/domain/mining/*.test.ts`
- `fixtures/mining/*.json` (hand-built logs, if any are not inline)

## Validation Gate

```bash
set -euo pipefail
npx vitest run src/domain/mining
npm run typecheck
npm run lint
if grep -rnE "from ['\"](@forge/|node:(fs|http|https|net)|fs['\"])" src/domain/mining; then echo "I/O import in domain"; exit 1; fi
./scripts/landing-checks.sh --fast
```

## Handoff → M2-02, M2-03, M2-05, M3-03, M3-10

Comment with:
- the exported `mine()` signature and the `MiningResult` / `DraftStep` / branch-candidate types
- the step-key format (M2-08 versions and M3-03 replay key on it)
- the default θ and flip window

M2-02 consumes the branch candidates. M2-03 calls `mine()` inside the collect consumer. M2-05 scores
its output. M3-10 compares it with pm4py.
