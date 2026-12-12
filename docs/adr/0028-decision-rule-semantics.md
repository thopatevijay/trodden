# 0028. Decision rules: who is compared, what a leaf is, and when the owner decides

Status: accepted (2026-12-12, M2-02)

## Context

[ADR-0007](0007-discovery-algorithm.md) fixes the method for branch conditions: single-attribute rules, at least 5 cases per leaf, depth at most 2, otherwise "owner decides". It does not fix which cases are compared, how missing values count, or how far the search goes. These choices change the numbers the owner sees ("9 of 9"), so they are recorded here.

## Decision

- **Population.** For a branch candidate from mining (M2-01):
  - **Positives** are the cases whose first-pass trace contains the branch activity.
  - **Negatives** are the cases that reached a decision point without it. A decision point is the source of a kept in-edge; `start` counts as every case.
- **Attributes** are keyed by field ID. A number is numeric, a string is categorical, and `null` or a missing value is neither.
- **Candidates.**
  - **Numeric:** `gt t` and `lte t` at each midpoint between sorted distinct values.
  - **Categorical:** `eq v` for each value. `in` with 2–3 values, drawn from the values seen among positives, and only when there are at most 8 such values (at most 84 sets per field).
- **Leaves.** A condition splits the population into a *match* leaf (it evaluates true) and a *rest* leaf (everything else, missing values included). The match leaf is the one that predicts the branch.
- **Acceptance.** Each leaf must have ≥ 5 cases, and the match leaf's purity (positives ÷ match size) must be ≥ 0.9.
  - **Ranking:** purity, then the larger match leaf, then field ID, then operator, then value.
- **Depth 2.** Tried only when no single condition qualifies. It searches inside the match leaf of the best depth-1 condition that has ≥ 5 cases per leaf (same ranking). The result is `{all: [c1, c2]}`. Its three leaves (c1 ∧ c2, c1 ∧ ¬c2, ¬c1) each need ≥ 5 cases, and c1 ∧ c2 needs purity ≥ 0.9.
- **Amended 2026-12-12 (M2-05).** The depth-2 search tries the nested split inside *every* depth-1 condition with ≥ 5 cases per leaf, not just the purest one. It keeps the best pair by purity, then match size, then the earlier depth-1 condition. Starting from the purest depth-1 leaf picked tiny, lucky leaves on continuous attributes, which the M2-05 eval exposed (contract-intake L0 rule recovery: 0.10–0.20 → 0.70–0.80). A depth-2 numeric threshold is then **centred** in the empty gap around it, among the cases where the other condition holds. This changes no matched case; it only settles a tie between equivalent thresholds. The two conditions are listed in field ID order. Splits are scored from sorted sweeps and value counts, so the wider search stays fast.
- **Amended 2026-12-12 (M2-05): ranking.** Splits that clear the purity bar rank first. Among them, the split explaining the most cases that took the step wins, then purity, then larger leaf, field ID, operator and value. The original purity-first ranking let a small, lucky, 100%-pure tail beat the true split on noisy logs. Measured on refund at 500 cases with 10% skip noise: `amount > 2637.5` (14/14, leaving 80 positives unexplained) beat `amount > 500` (about 0.9 pure). The purity bar (≥ 0.9) and the 5-case leaves are unchanged.
- **The owner decides** otherwise: `{kind: 'owner-decides', taken: positives, of: population, evidenceKeys}`.
- **Support** of an accepted rule is counted inside the condition: `n` = matched cases that took the step, `N` = matched cases. Counter-examples are listed with their issue IDs: matched but skipped, and took the step without matching.
- **Currency** comes only from the field metadata passed to the domain. It is never inferred from a value.

## Alternatives rejected

- **Classification trees or entropy gain over all attributes.** A non-expert cannot read the result, and the counts stop meaning "n of N cases".
- **Treating missing values as their own category.** It would invent rules like "Amount is empty".

## Consequences

Rules are readable and their counts can be checked by hand. Some real branches end as "owner decides", for example when a condition depends on three attributes or the data is too thin. The owner sees the reason and the counts.
