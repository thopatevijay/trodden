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
