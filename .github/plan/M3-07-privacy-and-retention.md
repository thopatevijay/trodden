---
title: "M3-07 · Privacy: roles by default, names setting, 90-day agent-read retention, account-ID purge, uninstall cleanup"
milestone: "M3 · Watch & Trust"
labels: ["security", "backend", "frontend"]
blocked_by: ["M1-05"]
estimate: "4h"
resources: []
needs: ["P-01"]
---

## Context

Trodden never rates people (PROJECT.md §9). Agent-read audits name users, and GDPR and India's DPDP
apply (architecture §1). [ADR-0026](../../docs/adr/0026-privacy-and-retention.md) decides:
- Teams and roles are shown by default; person names only behind an owner setting.
- Only Atlassian account IDs are stored, never emails.
- Agent-read audit rows expire after 90 days.
- Data is purged on uninstall.
- An account-ID purge serves Atlassian's personal-data reporting.

This serves Potential Impact (trust for a business team adopting it worldwide) and is part of the
security story the judges read.

## Scope

**Domain (`src/domain/privacy/`, pure)**
- `display.ts`: a `displayActor(actor, settings)` that returns the role or team label by default, and
  the name only when `showNames` is on.
- `retention.ts`: a `retentionCutoff(now)` of 90 days, and a selection rule: only `audit` rows of kind
  `agent_read`.

**Settings**
- `showNames`, per procedure, in KVS at key `settings:procedure:<procedureId>`.
- Only the owner or a project admin may change it, via `settings.setShowNames`, with IDs from
  `req.context` ([ADR-0011](../../docs/adr/0011-authorization.md)).
- Names are resolved at read time, as the user (bulk user lookup). They are never stored.
- A small toggle on the procedure settings area, following `docs/design/`, with strings in the i18n
  catalogue. This UI isn't in the label set, so it also passes `ui-reviewer`.

**Adapters**
- `src/adapters/jira/users.ts` strips every user object to `accountId` at the boundary.
- A test asserts that no `emailAddress`, `displayName` or `avatarUrls` reaches the SQL adapters.

**Retention job (`src/handlers/triggers/daily-retention.ts`)**
- A daily `scheduledTrigger` deletes expired `agent_read` audit rows in batches (`LIMIT`, under the
  5 s SELECT budget, [ADR-0003](../../docs/adr/0003-forge-sql-system-of-record.md)).
- This is the documented exception to append-only.
- It is idempotent.

**Account-ID purge (`src/handlers/triggers/personal-data.ts`)**
- A periodic job reports the stored account IDs to Atlassian's personal data reporting API for Forge
  apps. Verify the exact endpoint, batch size and cadence in the Forge docs on the day, and cite the
  page in the PR.
- For accounts reported closed: replace the account ID with the constant `erased` in
  `procedure.owner_account_id`, `version.approved_by` and the audit actor columns. Delete that
  account's `agent_read` rows.
- One statement per table per batch, idempotent.
- Record the deliberate exception to immutable version rows in an ADR-0026 note.

**Uninstall**
- Verify from the Forge docs what happens to Forge SQL and KVS data on uninstall, and how long it is
  kept. Record it in `docs/evidence/privacy.md`, with the doc link.
- Add an uninstall lifecycle handler only if the platform needs one for SOP text and audit, and the
  docs confirm the handler runs. Otherwise, explain why none is needed.
- The sample project in Jira is site data. The judges' guide (M4-01) says to "Remove sample" before
  uninstalling.

**Privacy notes.** `docs/evidence/privacy.md` records:
- what is stored, where, and for how long
- the purge paths
- the shown-by-default rule

## Out of scope

- Comment quotes (only on accepted steps: M3-08 enforces them)
- Region pinning (the platform's data residency applies; ADR-0018)
- A UI listing audit history beyond the issue panel line (M2-12)

## Acceptance Criteria

- [ ] `npx vitest run src/domain/privacy src/adapters/jira/users` passes:
  - roles by default and names only when the setting is on
  - users stripped to `accountId`
- [ ] A schema test confirms that no table in `src/adapters/sql/migrations.ts` has an `email` column
      (`grep` plus the test)
- [ ] The retention job test, on seeded rows:
  - deletes only `agent_read` rows older than 90 days
  - leaves version rows, approvals and drift decisions
  - a second run deletes nothing
- [ ] The purge test, on a recorded or documented response marking an account closed:
  - its ID becomes `erased` in all three places
  - its `agent_read` rows are gone
  - a re-run is a no-op
- [ ] `settings.setShowNames` refuses non-owner non-admins, and ignores payload IDs
- [ ] `docs/evidence/privacy.md` exists and cites the Forge doc pages for personal data reporting and
      uninstall data deletion
- [ ] The toggle's states are rendered in tests; axe has no serious or critical violations

## Deliverables

- `src/domain/privacy/{display,retention}.ts` + tests
- `src/adapters/jira/users.ts`
- `src/handlers/triggers/{daily-retention,personal-data}.ts`
- `settings.setShowNames`
- the toggle in `static/ui/src/screens/procedure/settings/`
- `manifest.yml` scheduled triggers
- `docs/evidence/privacy.md`
- an ADR-0026 note

## Validation Gate

```bash
set -euo pipefail
npx vitest run src/domain/privacy src/adapters/jira/users src/handlers/triggers/daily-retention src/handlers/triggers/personal-data static/ui/src/screens/procedure/settings
npm run typecheck
npm run lint
node scripts/validate-manifest.mjs
! grep -niE 'email' src/adapters/sql/migrations.ts
grep -E 'uninstall' docs/evidence/privacy.md
grep -E '90' docs/evidence/privacy.md
./scripts/landing-checks.sh --fast
```

## Handoff

- **M3-06** and **M2-12** (the issue panel) must use `displayActor`.
- **M3-GATE** checks names hidden by default, and that the data is gone after the reinstall in the
  clean-state step.
- **M4-01** and **M4-02** need the privacy summary from `docs/evidence/privacy.md`.
