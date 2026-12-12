# 0026. Privacy and retention

Status: accepted (2026-12-12, /kickoff Approval 2)

## Context

The product never rates people (dossier exclusion). DPDP and GDPR apply. Agent-read audits name users.

## Decision

Teams and roles are shown by default; person names appear only behind an owner setting. Only Atlassian account IDs are stored, never emails. Comment quotes are stored only on accepted steps. Agent-read audit rows expire after 90 days. Data is purged on uninstall, and an account-ID purge handles Atlassian personal-data reporting.

## Alternatives rejected

Storing raw comments; named people by default.

## Consequences

Fewer details on screen by default, by design.

## Note (2026-12-12, M3-07): two deliberate exceptions to append-only

1. **Retention.** A daily job deletes `audit` rows of kind `agent_read` older than 90 days, in batches of 500.
2. **Account-ID purge.** When Atlassian's personal-data reporting API (`report:personal-data`, a 7-day cycle) marks an account closed, its `agent_read` rows are deleted and its ID becomes `erased` in every account column, **including the otherwise immutable `version.approved_by`**. That is `work_procedure.owner_account_id` and `created_by`, `run.started_by`, `version.approved_by`, `drift_alert.resolved_by` and `audit.actor_account_id`.

Both live only in `src/adapters/sql/privacy.ts`; a test fails if any other module updates or deletes audit rows or rewrites versions. "Show names" is per procedure (owner or project admin), in KVS `settings:procedure:<id>`, off by default. Uninstall needs no handler: Forge soft-deletes the installation's SQL and KVS data and destroys it after its retention period. Evidence: [`docs/evidence/privacy.md`](../evidence/privacy.md).

