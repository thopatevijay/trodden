# 0003. Forge SQL is the system of record

Status: accepted (2026-12-12, /kickoff Approval 2)

## Context

Procedures, versions, rolling-window drift checks and evidence joins are relational queries. Volumes are KB per run, inside the 1 GiB production limit.

## Decision

Forge SQL holds procedures, versions, runs, run results, SOPs, checks, alerts, audit and sample state. KVS holds only the token counter, settings and the discovery lease. Runs store aggregates (graph, variants, evidence keys), never raw event snapshots.

## Alternatives rejected

KVS custom entities (20 entities, 7 indexes; awkward window queries); storing raw case snapshots.

## Consequences

SELECT queries must stay under 5 s, so tables are indexed on the core queries. Migrations go through `migrationRunner` ([ADR-0023](0023-migrations-on-lifecycle.md)).
