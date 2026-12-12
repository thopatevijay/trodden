# 0017. Cost model

Status: accepted (2026-12-12, /kickoff Approval 2)

## Context

Forge LLM has no free quota and bills the app developer.

## Decision

Haiku 5.5 at ≈ 25k input and 3k output tokens per discovery ≈ $0.02. Launch ceiling ≤ $25/month. At 100× ≈ $2,000/month, covered by per-site Marketplace pricing. Hosting uses the Forge allowance (verified in M0-00).

## Alternatives rejected

Sonnet everywhere.

## Consequences

The budget is enforced by the per-install cap ([ADR-0013](0013-agent-governance.md)).
