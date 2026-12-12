---
title: "M2-02 · Decision rules: single-attribute splits, ≥ 5 cases per leaf, depth ≤ 2, \"owner decides\""
milestone: "M2 · Core Loop"
labels: ["backend"]
blocked_by: ["M2-01"]
estimate: "4h"
resources: []
needs: ["P-01"]
---

## Context

The storyboard's evidence moment is a branch: "Amount > 500 → Finance approval, 9 of 9 cases".
Branches with conditions are what separate an approved procedure from a list of statuses, so this
serves **Innovation** and **Technological Implementation**.

[ADR-0007](../../docs/adr/0007-discovery-algorithm.md) fixes the method:
- single-attribute decision rules
- at least 5 cases per leaf
- depth at most 2
- otherwise "owner decides"

No black-box classifiers: a non-expert must be able to read the rule and its count.

Conditions are expressed in the same fixed grammar that SOP mapping uses
([ADR-0022](../../docs/adr/0022-sop-mapping-grammar.md): field ID, operator, value). Thresholds are
plain numbers with an optional currency ([ADR-0018](../../docs/adr/0018-global-readiness.md)).
Attributes are keyed by **field ID** ([ADR-0024](../../docs/adr/0024-stable-ids.md)). This is pure
domain code.

## Scope

1. `src/domain/rules/condition.ts`: the grammar type, shared with M3-01:
   ```ts
   type Condition =
     | { fieldId: string; op: "gt" | "gte" | "lt" | "lte"; value: number; currency?: string }
     | { fieldId: string; op: "eq" | "in"; value: string | string[] };
   type Rule = Condition | { all: [Condition, Condition] };   // depth ≤ 2
   ```
   Also `evaluate(rule, attributes)`, and `toPlain(rule, fieldNames)` for display. Field names are
   passed in at read time, never stored.
2. `src/domain/rules/decision-rules.ts`: `explainBranches(log, mining): BranchRule[]`. For each
   branch candidate from M2-01:
   - The **positive** cases took the branch activity; the **negative** cases passed the same
     decision point without it.
   - Numeric attributes: try thresholds at the midpoints of sorted distinct values, with `gt` /
     `lte` splits.
   - Categorical attributes: try `eq` per value, then `in` for small value sets (≤ 3 values).
   - Accept the best split by leaf purity when **each leaf has ≥ 5 cases** and the leaf that
     predicts the branch has purity ≥ 0.9. Ties break on purity, then larger leaf, then field ID.
   - If no single attribute qualifies, try one nested split inside the better leaf (depth 2), under
     the same rules.
   - Otherwise return `{ kind: "owner-decides", taken: n, of: N, evidenceKeys }`.
3. Each accepted rule carries:
   - `support { n, N }` inside the condition, so "9 of 9" means 9 cases matched the condition and
     all 9 took the step
   - the counter-examples, with their issue IDs (cases that matched the condition but skipped the
     step, or the reverse)
   - `evidenceKeys`
4. A currency is copied from the field's metadata when the case attributes carry one. It is never
   inferred.
5. Plug into the `MiningResult` → `Draft` assembly. Export
   `buildDraft(log, options): Draft | NotEnoughSignal` from `src/domain/discovery/draft.ts`, which
   calls `mine()` then `explainBranches()`. M2-03 calls this one function.

Tests run on hand-built logs and on the M0-03 recorded fixtures (`fixtures/jira/`).

## Out of scope

- SOP sentence mapping into the grammar (M3-01; it reuses `Condition`)
- Precision/recall over noise levels (M2-05)
- Rendering conditions in the UI (M2-07) or for agents (M2-09)

## Acceptance Criteria

- [ ] A log with 50 cases, where all 9 cases with `amount > 500` take Finance approval and none of
      the other 41 does, returns `{ fieldId: <amount>, op: "gt", value: 500 }` with support 9 of 9
- [ ] A categorical case (7 of 7 `accountType = enterprise` take Legal check) returns an `eq` rule
      with support 7 of 7
- [ ] A split whose smaller leaf has 4 cases is rejected; the result is `owner-decides` with
      n of N and evidence keys
- [ ] A branch explained only by two attributes together returns an `all` rule of depth 2. A case
      that would need depth 3 returns `owner-decides`
- [ ] A rule with 1 counter-example in 10 (purity 0.9) is accepted, and the counter-example's
      issue ID is listed. Purity 0.85 is rejected
- [ ] The threshold is a plain number. A currency appears only when the fixture's field metadata has
      one
- [ ] Attributes are keyed by field ID. Renaming the field gives a deep-equal rule
- [ ] Determinism: shuffled input gives a deep-equal output (property test, 20 shuffles)
- [ ] `buildDraft()` on fewer than 30 cases returns `not-enough-signal` unchanged from M2-01
- [ ] `npm run typecheck`, `npm run lint` and `./scripts/landing-checks.sh --fast` pass

## Deliverables

- `src/domain/rules/{condition,decision-rules}.ts` and tests
- `src/domain/discovery/draft.ts` (`buildDraft`) and tests

## Validation Gate

```bash
set -euo pipefail
npx vitest run src/domain/rules src/domain/discovery
npm run typecheck
npm run lint
./scripts/landing-checks.sh --fast
```

## Handoff → M2-03, M2-05, M2-07, M2-09, M3-01

Comment with:
- the `Condition` / `Rule` / `BranchRule` / `Draft` types
- `buildDraft()`'s signature

M2-03 calls `buildDraft()`. M2-05 scores branch recovery. M2-07 and M2-09 render rules with
`toPlain()`. M3-01 maps SOP sentences into `Condition`.
