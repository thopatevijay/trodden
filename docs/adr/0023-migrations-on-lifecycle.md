# 0023. Migrations on install, upgrade and first use

Status: accepted (2026-12-12, /kickoff Approval 2)

## Context

A resolver can run before migrations finish.

## Decision

Call the idempotent `migrationRunner.run()` from the installed/upgraded lifecycle trigger, and lazily on first use (cached per invocation). The UI shows "Setting up…" until it is ready.

## Alternatives rejected

Manual migration step.

## Consequences

None.
