# 0008. The LLM writes wording, never structure

Status: accepted (2026-12-12, /kickoff Approval 2)

## Context

LLMs replace evidence with a textbook process and add unsupported steps (WONDERBREAD; 2025 work). The product's promise is evidence per step.

## Decision

Claude Haiku 5.5 via `@forge/llm`, with a forced tool call whose output is validated against a schema. It may only label or merge existing step keys, map SOP sentences ([ADR-0022](0022-sop-mapping-grammar.md)), and suggest comment-derived activities (marked suggested and quoted). Output that references an unknown key is discarded. A failure, cap or moderation block falls back to deterministic labels.

## Alternatives rejected

LLM generates the procedure; Sonnet for labelling.

## Consequences

Costs about $0.02 per discovery. The product works fully without the LLM.
