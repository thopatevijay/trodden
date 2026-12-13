# 0004. Consistency from append-only rows and unique keys

Status: accepted (2026-12-12, /kickoff Approval 2)

## Context

Forge SQL runs one statement per call, so there are no multi-statement transactions. Approvals must never be lost or forked.

## Decision

Versions are append-only rows with UNIQUE (`procedure_id`, `n`). Approval is one `INSERT … SELECT` guarded on `base_n` = the current max version. The current version is derived as `max(n)`. The version row is the approval record; other audit rows use idempotency keys.

## Alternatives rejected

Pointer and status columns updated across tables.

## Consequences

A concurrent or stale approval fails cleanly. The UI must handle the conflict by reloading the draft.

## Amendment (2026-12-13, M2-12): version graph edges carry their case counts

The replay graph M3-03 stores in `version.steps_json.graph.edges` gains an optional `cases`. That is the draft's directly-follows count: distinct cases per direct transition, from the event log. It is copied at approval, like every other count, and never edited.

It gives each option of an owner-decides split its own count, "taken of reached": the edge `split → option` over the decision step's support. The count is never derived by subtraction. That is `splitOptions()` in `src/domain/replay/position.ts`.

Versions approved without counts show no per-option count rather than a guessed one. The field is additive, so the schema number stays 1.
