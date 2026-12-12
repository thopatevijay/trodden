# 0007. Directly-follows graph, spine and single-attribute rules

Status: accepted (2026-12-12, /kickoff Approval 2)

## Context

Studies of Jira process mining (Marques et al.; Coremans et al., ICSME 2023) found alpha, heuristics and inductive miners produce tangled or misleading models on small, noisy ticket logs. Plain transition graphs held up.

## Decision

Build a directly-follows graph per project × issue type. Filter edges below max(2 cases, 5–10% of outgoing). The spine is the dominant path. Branch conditions come from single-attribute decision rules (≥ 5 cases per leaf, depth ≤ 2), otherwise "owner decides". Quick back-and-forth flips are merged and reopens collapsed into rework loops. Outliers are shown, not hidden. Conformance replays new cases against the approved graph.

## Amendment (2026-12-12, BL-01)

After the frequency filter, an edge is kept only if its source can be reached from `start` over kept edges. A kept edge out of an activity whose every in-edge was dropped belongs to no path through the graph. It is reported with the dropped edges (`filteredEdges`) and makes no branch candidate. This was found by the pm4py cross-check (M3-10): on Apache ARROW bugs, Resolved → Reopened was dropped, but Reopened's out-edges were kept.

## Alternatives rejected

Inductive or heuristics miner, Petri nets, alignments; pm4py in the bundle (AGPL).

## Consequences

Explainable to non-experts ("9 of 9 cases"). pm4py is used offline only, to cross-check ([ADR-0014](0014-evals.md)).
