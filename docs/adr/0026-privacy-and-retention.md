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
