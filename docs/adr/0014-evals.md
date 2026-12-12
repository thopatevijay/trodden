# 0014. Evals that a judge can trust

Status: accepted (2026-12-12, /kickoff Approval 2)

## Context

Accuracy measured on a sample generated from the same ground truth is circular.

## Decision

CI generates event logs from ground-truth procedures with controlled noise (skips, reorders, stand-up batching, mislabelled transitions, rework) across seeds, and reports step precision/recall per noise level. Injection fixtures run on recorded LLM responses. A trajectory eval of at least 20 runs checks that the Rovo agent calls the action before the demo is recorded. An offline pm4py cross-check on a public Jira dataset is published in `docs/evidence/`. The claim is narrowed to work types with ≥ 30 resolved items and ≥ 3 activities.

## Alternatives rejected

A single scripted sample; manual checking.

## Consequences

A prompt, model or tool-schema change merges only with evals green.
