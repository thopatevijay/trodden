# 0013. Read-only agent, human approval, caps and kill switch

Status: accepted (2026-12-12, /kickoff Approval 2)

## Context

The app developer pays for every Forge LLM call on every site. Agents act on what Trodden serves.

## Decision

Trodden's agent is read-only; its blast radius is text. The owner's approval is the human gate. Every agent read is audited and shown on the issue panel. A per-install daily token cap is a KVS counter updated in a KVS transaction; a run also has a maximum call count. An admin kill switch disables LLM calls and agent and MCP responses.

## Alternatives rejected

No caps.

## Consequences

A hit cap degrades to deterministic labels.
