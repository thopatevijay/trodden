---
title: "M0-02 · Platform recon: sample schema (company-managed project, global fields, workflow statuses as the user) and the Plan A / Plan B decision"
milestone: "M0 · Recon & Bootstrap"
labels: ["recon", "blocker-risk", "critical"]
blocked_by: ["M0-00"]
estimate: "4h"
resources: ["DEV_SITE"]
needs: ["P-01", "P-02", "P-04", "P-08", "P-11", "P-12", "P-13", "P-31"]
---

## Context

The hero demo (storyboard 1:00–3:40) runs on a sample workspace that the app must create **on an
empty judge's site** ([ADR-0021](../../docs/adr/0021-sample-workspace.md)). It is the highest-risk
ticket in the plan: if the schema cannot be created through public REST by the installing admin,
Technological Implementation and Presentation both fail on the judge's site. ADR-0021 leaves one
decision open, and this spike makes it:

- **Plan A**: the app creates real statuses and a workflow for the sample project, so each step is a
  real status transition (activities keyed by **status ID**, [ADR-0024](../../docs/adr/0024-stable-ids.md)).
- **Plan B**: the project keeps its template workflow, and each step is a change of a global "Stage"
  select field (activities keyed by **field ID + option ID**).

Known facts (`docs/research/notes/kickoff-b3-forge.md` §6): creating a project needs
`manage:jira-configuration` plus the *Administer Jira* global permission; `asApp()` on admin
endpoints has been reported to 403 even with the scope approved, so the safe path is `asUser()` from
`jira:adminPage`; there is no way to backdate history; custom fields can only be set through REST
when they are on the project's screens.

## Scope

Build a throwaway spike app in `spikes/sample-schema/` (its own `manifest.yml`, registered with
`forge register` as `trodden-spike-schema`, so the spike does not depend on M0-08). It has one
`jira:adminPage` (UI Kit is fine for a spike) with one button per step; each step's resolver calls
Jira **as the clicking admin** (`api.asUser()`) and, for comparison, the same call `asApp()`. Scopes:
`read:jira-work`, `write:jira-work`, `manage:jira-project`, `manage:jira-configuration`,
`read:jira-user`, no Confluence scopes, no `licensing`. Deploy with
`forge deploy -e development --non-interactive` and install on `FORGE_DEV_SITE`. The admin clicks
are done in the browser on the owner's logged-in session (Chrome MCP), or by the owner if no session
is available; that is the only owner step.

Run each step and record the raw response (status, headers that matter, body) as a fixture. Verify
every endpoint path against the Jira v3 OpenAPI spec on the day.

| Step | Call (verify on the day) | Plan |
|---|---|---|
| S1 | `POST /rest/api/3/project` company-managed business project, key chosen at runtime (`TRODSPK`, then `TRODSPK2` on collision), `leadAccountId` = the clicking admin | both |
| S2 | `POST /rest/api/3/field` ×3 global custom fields: Amount (number), Account type (select), Team (select); then contexts and options | both |
| S3 | Add the fields to the project's create/edit screens (screen scheme lookup + `POST /rest/api/3/screens/{id}/tabs/{tab}/fields`) | both |
| S4 | Optional: create an issue type "Refund over policy limit" and add it to the project's issue type scheme | both |
| A1 | `POST /rest/api/3/statuses` ×6 (Triage, Finance approval, Legal check, Refund issued, …), project-scoped vs global | A |
| A2 | `POST /rest/api/3/workflows/create` with those statuses and transitions | A |
| A3 | Create a workflow scheme mapping the sample issue type to the workflow | A |
| A4 | Assign the scheme to the (still empty) project | A |
| A5 | Create one issue, transition it through every status, set Team at each step | A |
| B1 | Global "Stage" select field + options, on the project's screens | B |
| B2 | Create one issue, set Stage through every option, set Team at each step | B |
| R1 | `POST /rest/api/3/changelog/bulkfetch` for the issue with `fieldIds` [`status` or Stage, Team]: do the entries carry status IDs / option IDs and the Team change in the same history item? | both |
| T1 | Teardown: delete issue, project (permanently, not just to trash), workflow scheme, workflow, statuses, fields; record what cannot be deleted | both |

Run the whole sequence **twice from a clean state** (after T1), and re-run each step once without
teardown to see how it fails on a second run (needed for M2-04's resumable, adoptable seeding).

**The decision criterion (write it verbatim into the evidence file and apply it):**

> **Plan A** is chosen if and only if S1–S3 and A1–A5 all return 2xx when called `asUser()` by a
> site admin from the app's admin page with only the scopes listed above, in **both** clean runs;
> no step needs a manual action in Jira's UI; R1 returns the status changes with status IDs; and T1
> removes everything A1–A4 created. Otherwise **Plan B** is chosen, provided S1–S3, B1, B2 and R1
> (returning Stage option IDs and Team changes) pass by the same rule. If both pass, Plan A wins
> (real statuses make the demo and conformance replay native). If neither passes, the ticket fails:
> log a `blocker-risk` entry on BL-01 and tell the owner the same day.

Also record, for each step, the `asApp()` result (expected 403 on admin endpoints), the number of
REST calls and the wall time of S1–S3 + A1–A4 (or B1), because M2-04 runs them in a consumer and
the sample-reset budget is ≤ 2 min (`docs/architecture.md` §1).

## Out of scope

- Seeding the ~50 cases, ground truth and resumable seeding (M2-04)
- Product code under `src/` (the spike app is throwaway; M2-04 reimplements from the fixtures)
- Points measurement (M0-03)

## Acceptance Criteria

- [ ] Spike app deployed to `development` and installed on the dev site (`forge install list` in `spikes/sample-schema` shows it)
- [ ] Every step S1–T1 has a recorded fixture in `fixtures/sample-schema/` with its HTTP status, for `asUser` and `asApp`, from both clean runs (`<step>.<asUser|asApp>.run<1|2>.json`)
- [ ] Fixtures are scrubbed: no real site hostname, cloud ID, account ID or email (grep below)
- [ ] `docs/evidence/sample-schema-plan.md` states the criterion verbatim, a results table per step (status, calls, wall time), the second-run failure modes, what teardown cannot delete, and one line `**Decision:** Plan A` or `**Decision:** Plan B`
- [ ] The decision follows from the table by the criterion (a reviewer can re-derive it)
- [ ] Teardown run: the spike project and fields are gone from the dev site (a `GET /rest/api/3/project/{key}` fixture returning 404 recorded as `T1.verify.json`), and the spike app is uninstalled (`forge uninstall`)
- [ ] Raw notes and screenshots of the admin clicks are in `docs/recon/sample-schema/` (gitignored, untracked)

## Deliverables

- `spikes/sample-schema/` (spike app: `manifest.yml`, `src/index.ts`, `package.json`)
- `fixtures/sample-schema/*.json`
- `docs/evidence/sample-schema-plan.md`
- `docs/recon/sample-schema/` (gitignored)

## Validation Gate

```bash
set -euo pipefail
ls fixtures/sample-schema/*.json >/dev/null
for f in fixtures/sample-schema/*.json; do jq empty "$f"; done
for s in S1 S2 S3 R1 T1; do ls fixtures/sample-schema/$s.*.json >/dev/null; done
ls fixtures/sample-schema/A1.*.json fixtures/sample-schema/B1.*.json >/dev/null
# scrubbed: no real hostnames, account IDs or emails
if grep -rnE '[a-z0-9-]+\.atlassian\.net' fixtures/sample-schema | grep -v 'example\.atlassian\.net'; then echo "forbidden match above"; exit 1; fi
if grep -rnE '712020:|"accountId": *"[0-9a-f]{24}"|[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[a-z]{2,}' fixtures/sample-schema; then echo "forbidden match above"; exit 1; fi
grep -qE '^\*\*Decision:\*\* Plan (A|B)$' docs/evidence/sample-schema-plan.md
grep -q 'Plan A\*\* is chosen if and only if' docs/evidence/sample-schema-plan.md
grep -iq 'manage:jira-configuration' docs/evidence/sample-schema-plan.md
if grep -nE 'confluence|^\s*licensing:' spikes/sample-schema/manifest.yml; then echo "forbidden match above"; exit 1; fi
git check-ignore -q docs/recon/sample-schema/x
./scripts/check-no-secrets.sh
```

## Handoff

- **M2-04** (sample workspace) needs: the decision, the exact call sequence with its fixtures, the
  second-run failure modes (for resume and adopt), what teardown cannot remove (for "Remove sample"),
  and the measured setup time against the 2-minute reset budget.
- **M2-01 / M3-03** need: whether activities are status IDs (Plan A) or Stage option IDs (Plan B),
  and the R1 changelog shape, so mining and replay key activities correctly (ADR-0024).
- **M0-01**: if Q3 (may the app create a project on a judge's site) is still open, add the measured
  scopes and permissions to the question.
- Comment on this issue: the decision line, the criterion results table, and a link to the evidence file.
- Append a dated "Update" line to ADR-0021 naming the chosen plan and linking the evidence file
  (part of this ticket's PR).
