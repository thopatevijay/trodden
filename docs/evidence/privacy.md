# Privacy: what Trodden stores, for how long, and how it is purged (M3-07)

This is how the published privacy policy (Trodden — Privacy Policy, gist updated 2026-12-12) is
implemented. Decisions are in [ADR-0026](../adr/0026-privacy-and-retention.md). Forge doc pages
were read on 2026-12-12.

## What is stored, and where

Everything lives in Forge-hosted storage on the installing site (Forge SQL and Forge KVS). Nothing
leaves Atlassian.

| Data | Where | Personal data in it | Kept |
|---|---|---|---|
| Procedures, versions, steps, branches, counts, evidence keys | Forge SQL (`work_procedure`, `version`, `run`, `run_result`, `conformance_check`, `drift_alert`) | **Atlassian account IDs only**, in six columns: `work_procedure.owner_account_id` and `created_by`, `run.started_by`, `version.approved_by`, `drift_alert.resolved_by`, `audit.actor_account_id` | while installed |
| Audit (approvals, drift decisions, publications) | Forge SQL `audit` | the actor's account ID | while installed |
| **Agent-read audit** (who read which version, by minute) | Forge SQL `audit`, `kind = 'agent_read'` | the reader's account ID, also inside `idem_key` | **90 days**, then deleted |
| "Show people's names" per procedure | Forge KVS `settings:procedure:<procedureId>` = `{showNames}` | none | while installed |
| Personal-data report progress | Forge KVS `privacy:report` = `{cycleStartedAt, cursor, done}` | the last account ID reported in the current cycle | overwritten each cycle |

What is **never** stored:

- **Emails.** No column holds an email. `src/adapters/sql/privacy.test.ts` checks every migration
  for an `email` column, and the gate greps for it.
- **Display names and avatars.** `src/adapters/jira/users.ts` reduces every Jira user object to
  `{ accountId }` at the boundary (`stripUsers`, `toAccountRef`). This is tested on recorded
  changelog, comment and project bodies. A test also feeds recorded authors through the SQL
  adapters and asserts that no `emailAddress`, `displayName` or `avatarUrls` value reaches any
  statement or bound value.
- **Names, even when shown.** Names are looked up at read time, as the viewing user
  (`lookupNames`, `GET /rest/api/3/user/bulk`), and held in memory only.

## Shown by default: roles and teams, not names

`displayActor(actor, settings, viewer)` in `src/domain/privacy/display.ts` decides what to show:

| Case | Shown |
|---|---|
| The viewer is the person | "you" |
| An erased (closed) account | "erased" (no name is looked up) |
| `showNames` is on and a name was resolved | the name |
| A team label is set | the team |
| Otherwise | the role: "the procedure owner", "a project admin" or "a user" |

`showNames` is **off by default**. It can be changed per procedure only by the procedure owner or a
project admin, through `settings.setShowNames`:

- Guarded by browse.
- The account and project come from `req.context` only.
- The payload's `procedureId` is matched inside the context project, and other payload IDs are ignored.
- Anyone else gets the same `not_found` as a missing procedure (ADR-0011).

The toggle lives at `static/ui/src/screens/procedure/settings/ShowNamesToggle.tsx`.

## Retention: agent reads expire after 90 days

- **Job.** `src/handlers/triggers/daily-retention.ts` is a `scheduledTrigger` with `interval: day`.
- **What it deletes.** `audit` rows of kind `agent_read` with `created_at` older than **90** days
  (`retentionCutoff(now) = now − 90 days`). Nothing else expires: approvals, drift decisions,
  publications and version rows are kept.
- **Batches.** 500 rows per batch: `SELECT id … ORDER BY created_at LIMIT 500` on
  `idx_audit_kind_created`, then `DELETE … WHERE id IN (…) AND kind = 'agent_read' AND created_at < cutoff`.
  This runs within a 40 s budget, and the next day continues.
- **Idempotent.** A second run deletes nothing. Tested in `daily-retention.test.ts` on seeded rows,
  against a real SQL engine.

## Account closure: the personal-data purge

Forge doc: [User privacy guidelines](https://developer.atlassian.com/platform/forge/user-privacy-guidelines/)
(last updated 30 Oct 2024). It says:

- **Who must report.** Apps storing personal data, including in Forge storage, "must report user
  personal data, using the Personal data reporting API".
- **How.** `POST /app/report-accounts/`, body `{accounts: [{accountId, updatedAt}]}`, "up to 90
  accounts" a request, scope `report:personal-data`.
- **Responses.** 200 lists the accounts needing action (`status: closed | updated`); 204 means no
  action; 429 means wait for `Retry-After`.
- **Cadence.** "By default, the cycle period is 7 days."

The implementation:

- **Job.** `src/handlers/triggers/personal-data.ts` is a daily `scheduledTrigger`.
- **Reporting.** It walks every stored account ID (all six columns, excluding `erased`) in account-ID
  order. Each is reported through `@forge/api` `privacy.reportPersonalData` (90 per call) **at most
  once per 7-day cycle**, with `updatedAt` = the latest write of data about that account.
- **Closed accounts** are erased in the same run, **within 7 days of Atlassian reporting the
  closure**:
  - their `agent_read` rows are deleted;
  - every other stored copy of their account ID becomes the constant `erased`, in all six columns
    (procedure owner, version approver, audit actor, and the rest).
- **Batches.** One statement per table and column per batch, `IN (…)` over the batch.
- **Errors.** `updated` needs no action, since only the ID is stored. A 429 or any error stops the
  run with the cursor saved in KVS; the next day resumes from it.
- **Idempotent.** A re-run inside the cycle is skipped, and in the next cycle nothing matches.
  Tested in `personal-data.test.ts` with the real `@forge/api` reporter over the documented
  200/204/429 responses (`fixtures/atlassian/report-accounts.json`).

Rewriting `version.approved_by` and deleting or rewriting `audit` rows are the **only exceptions
to append-only**. They live in one module, `src/adapters/sql/privacy.ts`, and a test fails if any
other file in `src/` updates or deletes audit rows or rewrites versions (ADR-0026 note).

**Deployment.** The scope `report:personal-data` is new. Adding a scope is a major version: the
next production deploy needs `approve_major=true`, and each site's admin approves the upgrade.

## Uninstall

Forge doc: [Hosted storage data lifecycle](https://developer.atlassian.com/platform/forge/storage-reference/hosted-storage-data-lifecycle/)
(last updated 9 Dec 2026) covers KVS, Custom Entity Store, Forge SQL and Object Store. It says:
"When an app is uninstalled, the data is first 'soft deleted' and then retained for the rest of the
retention period as outlined in the Atlassian SOC 2 report". The recovery window it gives is 28
days from uninstallation.

Each installation has its own Forge SQL database
([Forge SQL](https://developer.atlassian.com/platform/forge/storage-reference/sql/)). So **on
uninstall, Atlassian deletes all Trodden data for that site** (procedures, audit, settings, report
state), keeps a soft-deleted copy for its standard retention period, then destroys it. The policy
says exactly this.

**No uninstall handler.** The [lifecycle events page](https://developer.atlassian.com/platform/forge/events-reference/life-cycle/)
offers a pre-uninstall trigger (55 s, delivery not guaranteed, and "once the uninstallation
completes, product API calls may not work"). An app-side wipe there would not change Atlassian's
retained copy, and the platform already deletes everything Trodden stores, SOP text and audit
included, since both are only in Forge SQL. So a handler would add a failure mode without removing
any data.

**Jira data.** The sample project created in Jira is site data, not app storage, and an uninstall
leaves it. The judges' guide (M4-01) says to "Remove sample" before uninstalling.

## Where each rule is tested

| Rule | Test |
|---|---|
| Roles by default, names only with the setting | `src/domain/privacy/privacy.test.ts` |
| Users stripped to `accountId` | `src/adapters/jira/users.test.ts` |
| No email column; no user details reach SQL; append-only exception confined | `src/adapters/sql/privacy.test.ts` |
| 90-day retention, only `agent_read`, idempotent | `src/handlers/triggers/daily-retention.test.ts` |
| Purge on closure, all six columns, idempotent, 429 resume | `src/handlers/triggers/personal-data.test.ts` |
| Only owner or admin can change the setting; payload IDs ignored | `src/handlers/resolvers/settings.test.ts` |
| Toggle states render, and axe finds no serious or critical issue | `static/ui/src/screens/procedure/settings/ShowNamesToggle.test.tsx` |
