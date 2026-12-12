# 0006. Idempotency by natural keys

Status: accepted (2026-12-12, /kickoff Approval 2)

## Context

Queue events and Jira triggers are delivered at least once.

## Decision

Run steps are keyed by (`run_id`, `step`). Checks (`conformance_check`) have UNIQUE (`issue_id`, `resolved_at`, `version_n`). Alerts have UNIQUE (`procedure_id`, `version_n`, `deviation_key`, `window_end`). Teamwork Graph objects use `externalId = procedure id`, written as an upsert. Audit rows use UNIQUE `idem_key`.

## Alternatives rejected

Assuming exactly-once delivery.

## Consequences

Duplicates become no-ops.
