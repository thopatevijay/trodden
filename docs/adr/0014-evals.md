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

## Amendment (2026-12-14, M2-GATE; owner decision recorded on #31): team lines in the trajectory scorer

The trajectory scorer (`evals/trajectory/score.mjs`) counts a numbered answer line as an **invented step** when it names no step label. At the M2 gate, run-08 ("Which teams have to sign off on TROD-53?") answered with a numbered list of the step teams ("1. Support … 3. Finance approvals (If Amount > 500) …"), and each team line was scored as invented.

Decision: a numbered line that is **only a team name**, optionally with its condition (a parenthetical or a leading clause starting "If" or "When"), is not a step, so it can't be invented. Team names come from `expected.json` `teams` (the sample workspace's teams, checked against `SAMPLE_TEAMS` in a test), never from guesswork. Anything else on the line (for example "Support: call the customer") keeps it a step, which must name a label. The `steps` count used by the guard check is unchanged, and the **invented threshold stays 0**.
