# 0022. SOP comparison through a fixed grammar

Status: accepted (2026-12-12, /kickoff Approval 2)

## Context

"Written, never practised: manager sign-off under $100 (0 of 31)" needs the SOP text turned into steps and conditions, but counts must stay deterministic.

## Decision

The owner pastes or uploads SOP text. The LLM maps each sentence to an existing step key, or to a condition in a fixed grammar (field ID, operator, value). The domain core counts matching cases. Unmapped sentences show as "couldn't match". Every mapping needs the owner's confirmation. SOP text is kept until replaced and purged on uninstall.

## Alternatives rejected

LLM writes the gaps directly; Confluence page link.

## Consequences

Mapping quality is covered by evals on recorded responses.
