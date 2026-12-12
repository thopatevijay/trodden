# 0005. Long work runs in chained queue consumers

Status: accepted (2026-12-12, /kickoff Approval 2)

## Context

Resolvers time out at 25 s. Inference over 55 s and seeding are only possible in consumers (≤ 900 s). Jira issue events arrive at least once.

## Decision

Discovery is two queue steps, each carrying only `run_id` and checkpointed in `run`: collect+mine in one consumer (raw events stay in memory, ADR-0003), then label from stored aggregates. Seeding, conformance and Teamwork Graph publication are consumers. An `avi:jira:updated:issue` trigger feeds conformance, and an hourly scheduled reconciler catches missed events and pending publications. A KVS lease limits concurrent discoveries per app. A 429 response requeues with a delay that honours `Retry-After`.

## Alternatives rejected

Long work in resolvers; polling Jira from a five-minute trigger per site.

## Consequences

More moving parts, but each step can be resumed and tested on its own.
