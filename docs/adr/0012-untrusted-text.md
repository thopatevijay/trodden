# 0012. All text from Jira and users is untrusted

Status: accepted (2026-12-12, /kickoff Approval 2)

## Context

Comments, pasted SOP text, status names and field names can carry injected instructions that would flow into procedures agents follow.

## Decision

The LLM gets no side-effect tools and its output is schema-validated. Labels are length-capped and shown beside the deterministic label. Comment- and SOP-derived items need per-item owner acceptance (no bulk approve). Quotes are stored only on accepted steps, ≤ 280 characters. Agents receive the procedure inside a "data: approved procedure vN" envelope. Eval fixtures cover injection in comments, SOP text and status names.

## Alternatives rejected

Trusting Jira-native text.

## Consequences

A slower review for comment-derived suggestions, by design.
