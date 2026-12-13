# 0029. Conformance replay: the version's graph, deviation keys and verdicts

Status: accepted (2026-12-13, M3-03)

## Context

[ADR-0007](0007-discovery-algorithm.md) says that conformance replays new cases against the approved graph. A version (M2-08) stores its steps and branch rules, but it stores neither the run's edges nor the activities the run observed. Without the observed set, an activity the filter dropped (a real but rare status) can't be told apart from a status added to the workflow after approval. [ADR-0024](0024-stable-ids.md) says that a new status means "the workflow changed", never drift.

## Decision

**What is stored.** At approval, `version.steps_json` gains an optional `graph`:
- `activities`: every activity the run observed (the draft's steps, every variant trace and every filtered edge), sorted
- `edges`: the draft's directly-follows edges, including those through rejected steps

The graph goes in the JSON, not in a new column. It is written by the same single `INSERT … SELECT`, needs no migration, and keeps schema 1 readable. A version without a `graph` (approved before M3-03) knows only its kept and rejected steps, and has no edges.

**Replay** (`src/domain/conformance/replay.ts`), one case against one version:
1. An activity outside the version's activity set gives `workflow_changed` with the unknown IDs and no deviations.
2. Otherwise the case collapses to its first-pass trace exactly as in mining ([ADR-0027](0027-rework-first-pass-traces.md)). Rework is never a deviation.
3. These are the deviations, each keyed by kind and ref. A branch's ID is its step key:
   - `skipped:<stepKey>`: a spine step is missing, or a rule branch's step is missing although its rule holds on the case's attributes (same field IDs as the rule)
   - `wrong_branch:<stepKey>`: a rule branch's step was taken although its rule does not hold. A missing attribute never matches.
   - `extra:<activityId>`: a known activity that is not a step of the version (filtered by mining, or rejected by the owner)
   - `order:<stepKey>`: the step appears after a step of higher rank. Rank is the topological order over the version's edges, with ties and cycles broken by the draft's step order. A skip never causes an order deviation.
4. An owner-decides branch step is neither expected nor extra.
5. The verdict is `conforming` when there is no deviation, otherwise `deviating`. Deviations are sorted by key and are unique.

**Rate.** The rate is conforming ÷ (conforming + deviating). `workflow_changed` checks don't count.

## Alternatives rejected

- **A migration column (`version.graph_json`).** The migration conventions allow only `CREATE TABLE IF NOT EXISTS` steps, and `migrations.ts` is a hot file. The JSON already belongs to the version row and is written once.
- **Edge-by-edge order checks.** Every pair around a skipped step would also be reported as order, so one skip would yield two or three keys and inflate drift.
- **Reading the activity set back from `run_result`.** That would tie a check to a second table and to the run's retention, while the version is the approval record.

## Consequences

Deviation keys are stable across cases and versions, so drift (M3-04) can count them in a window. A version approved before M3-03 reports filtered activities as `workflow_changed`. That is conservative: it never invents drift.
