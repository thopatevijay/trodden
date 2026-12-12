# Sample schema recon: Plan A or Plan B (M0-02)

**Decision:** Plan A

The sample workspace (ADR-0021) gets real statuses and its own workflow. Activities are keyed by
**status ID** (ADR-0024). The steps below are measured on the dev site on 2026-12-12, with a
throwaway Forge app (`spikes/sample-schema/`, `jira:adminPage`, UI Kit) whose resolver calls Jira
as the clicking site admin (`asUser()`) and then, for comparison, as the app (`asApp()`).

## Setup

| | |
|---|---|
| App | `trodden-spike-schema`, Forge `nodejs24.x`, deployed to `development` (three deploys: 2.0.0, 2.1.0, then the second bug fix), installed on the dev site, uninstalled at the end |
| Scopes | `read:jira-work`, `write:jira-work`, `manage:jira-project`, `manage:jira-configuration`, `read:jira-user`. No Confluence scopes, no `licensing` |
| Caller | the site admin (Administer Jira), clicking buttons on the app's admin page in Jira settings → Apps |
| Endpoints | every path checked against the Jira Cloud v3 OpenAPI spec on 2026-12-12 |
| Runs | `run1` and `run2` from a clean state (each followed by T1 and a verify); `rerun-base` then `rerun` without teardown (second-run failure modes); `final` teardown and verify. `run3` and `run4` are extra clean runs made after fixing two spike bugs in the asApp variant of A2 (see "asApp") |
| Fixtures | `fixtures/sample-schema/<step>.<asUser\|asApp>.<run>.json`, 159 files: every call's method, path, request, status, wall time, rate-limit headers and body. The four T1 parts are merged into `T1.*`; the final 404 check is `T1.verify.json`. Scrubbed: site host, cloud ID, account IDs, emails, display names, avatars, time zones |

The project is created with the business template `jira-core-simplified-task-tracking`
(company-managed), key `TRODSPK` (then `TRODSPK2`… on collision). The fields are Amount (number),
Account type (select), Team (select: Support, Finance, Legal, Payments), Stage (select, Plan B
only). The six statuses are Triage, Finance approval, Legal check, Refund issued, Customer
notified and Closed. All spike objects are prefixed `TSPK`.

## The criterion (verbatim from the ticket)

> **Plan A** is chosen if and only if S1–S3 and A1–A5 all return 2xx when called `asUser()` by a
> site admin from the app's admin page with only the scopes listed above, in **both** clean runs;
> no step needs a manual action in Jira's UI; R1 returns the status changes with status IDs; and T1
> removes everything A1–A4 created. Otherwise **Plan B** is chosen, provided S1–S3, B1, B2 and R1
> (returning Stage option IDs and Team changes) pass by the same rule. If both pass, Plan A wins
> (real statuses make the demo and conformance replay native). If neither passes, the ticket fails:
> log a `blocker-risk` entry on BL-01 and tell the owner the same day.

The scopes above are the full list, including `manage:jira-configuration`, which project, field,
status and workflow administration needs.

## Results per step (clean runs)

Statuses are every call in order. A call marked *probe* is a deliberate comparison or fallback
check, not part of the step's path: A1 tries a project-scoped status first ("project-scoped vs
global"), and A5 first tries to set Team inside the transition.

| Step | Call(s) | run1 asUser | run2 asUser | run1 / run2 asApp | REST calls (asUser) | Wall ms run1 / run2 (asUser) |
|---|---|---|---|---|---|---|
| S1 | `GET /project/{key}` (free key?), `POST /project` | **2xx** 404, 201 | **2xx** 404, 201 | 2xx / 2xx | 2 | 4099 / 3886 |
| S2 | ×3: `POST /field`, `GET /field/{id}/context`, `POST …/context/{id}/option` | **2xx** 201,200,201,200,200,201,200,200 | **2xx** same | 2xx / 2xx | 8 | 2186 / 2309 |
| S3 | `GET /issuetypescreenscheme/project`, `…/mapping`, `GET /screenscheme`, `GET /screens/{id}/tabs`, `POST /screens/{id}/tabs/{tab}/fields` ×3 | **2xx** 200 ×7 | **2xx** 200 ×7 | 2xx / 2xx | 7 | 2143 / 1521 |
| S4 (optional) | `POST /issuetype`, `GET /issuetypescheme/project`, `PUT /issuetypescheme/{id}/issuetype` | **2xx** 201,200,204 | **2xx** same | 2xx / 2xx | 3 | 785 / 713 |
| A1 | *probe* `POST /statuses` project-scoped → 400 ("couldn't find project … in this scope": business projects take global statuses), `POST /statuses` global ×6 → 200 | **2xx** (400 probe), 200 | **2xx** (400 probe), 200 | 2xx / 2xx | 2 | 935 / 876 |
| A2 | `GET /resolution`, `POST /workflows/create` (Closed transition sets resolution Done) | **2xx** 200, 200 | **2xx** 200, 200 | spike bug in runs 1–3 (see asApp); **2xx in run4** | 2 | 1285 / 1261 |
| A3 | `POST /workflowscheme` (issue type → workflow) | **2xx** 201 | **2xx** 201 | 2xx / 2xx | 1 | 203 / 460 |
| A4 | `PUT /workflowscheme/project` (project still empty) | **2xx** 204 | **2xx** 204 | 2xx / 2xx | 1 | 428 / 614 |
| A5 | `POST /issue`; per step: `GET …/transitions`, `POST …/transitions`, `PUT /issue` (Team) | **2xx** 201, 200, (400 probe), 204, 204, … | **2xx** same | 2xx / 2xx | 17 | 11741 / 6791 |
| B1 | Stage field + 6 options, added to the screens | **2xx** 201,200,200,200,200 | **2xx** same | 2xx / 2xx | 5 | 1098 / 1188 |
| B2 | `POST /issue`; `PUT /issue` (Stage + Team) ×6 | **2xx** 201, 204 ×6 | **2xx** same | 2xx / 2xx | 7 | 4091 / 4344 |
| R1 | `POST /changelog/bulkfetch` (`fieldIds`: status, Team, Stage) | **2xx** 200 | **2xx** 200 | 2xx / 2xx | 1 | 169 / 153 |
| T1 | four resolver calls (T1a–d, each under the 25 s limit): issues, projects (`enableUndo=false`), workflow schemes, workflows, statuses, issue type screen schemes, screen schemes, screens, issue type schemes, field configuration schemes, fields, issue types | 2xx (issue deletes 403, see teardown) | 2xx | 2xx / 2xx | 43 | 15581 / 15353 |
| T1 verify | `GET /project/{key}` → **404**; searches for TSPK projects, fields, statuses, workflows, schemes, screens → total 0 | 404 + 0s | 404 + 0s | – | 7 | 1274 / 1064 |

**Setup time (the sample-reset budget is ≤ 2 min, `docs/architecture.md` §1):**
- **Plan A schema** (S1–S3 + A1–A4): 23 calls; 11.3 s (run1), 10.9 s (run2), 9.3 s (run4) asUser; 8.4–9.8 s asApp
- **Plan B schema** (S1–S3 + B1): 22 calls; 7.5–9.5 s
- **Per seeded case:** Plan A costs 17 calls (create + 5 transitions + 5 Team edits) at 5.9–11.7 s per case (mean 7.4 s over 8 runs). Plan B costs 7 calls at 3.6–4.7 s
- About 50 cases run sequentially would take about 6 min (Plan A), so M2-04 must seed cases in parallel to meet 2 min (see Handoff)
- Rate-limit headers stayed far from the limit (`x-ratelimit-limit` 200–350, remaining ≥ 198)

## Applying the criterion

| Condition | Result | Evidence |
|---|---|---|
| S1–S3 and A1–A5 return 2xx `asUser()`, in both clean runs | **pass** | `S1…A5.asUser.run1.json`, `….run2.json`: `ok: true`, every non-probe call 2xx |
| No manual action in Jira's UI | **pass** | the only UI action was clicking the app's own buttons; nothing was configured in Jira's settings |
| R1 returns the status changes with status IDs | **pass** | `R1.asUser.run1.json`: items `{"fieldId": "status", "from": "10307", "to": "10308"}` |
| T1 removes everything A1–A4 created | **pass** | `T1.verify.run1.json`, `T1.verify.run2.json`, `T1.verify.json`: 0 TSPK statuses, workflows and workflow schemes, project 404 |
| → Plan A passes | | |
| Plan B (S1–S3, B1, B2, R1 with Stage option IDs and Team) | also passes | `R1.asUser.run1.json` for the B2 issue: `customfield_<Stage>` and `customfield_<Team>` items with option IDs, in the same history |
| Both pass → **Plan A** | | |

## R1: the changelog shape (M2-01, M2-03, M3-03)

`POST /rest/api/3/changelog/bulkfetch` with `{"issueIdsOrKeys": [...], "fieldIds": ["status", "<team>", "<stage>"], "maxResults": 100}`
returns `{"issueChangeLogs": [{"issueId", "changeHistories": [{"id", "author", "created" (epoch ms), "items": [{"field", "fieldtype", "fieldId", "from", "fromString", "to", "toString"}]}]}]}`, newest history first.

- **Plan A:** each transition is one history with a single `status` item carrying status IDs (`from: "10303", to: "10304"`).
  - **Team is a separate, later history.** Setting Team inside the transition returns 400 ("Field 'customfield_…' cannot be set. It is not on the appropriate screen"), because the workflow has no transition screen.
  - The initial status has no history item. The collect consumer adds a synthetic creation record (M2-03).
- **Plan B:** Stage and Team, set in one `PUT`, land in **one** history with two items. The first Stage value has `from: null`.

## Second run without teardown (`rerun-base` then `rerun`)

| Step | What happens when the objects already exist |
|---|---|
| S1 | The free-key probe finds `TRODSPK` taken and uses `TRODSPK2`: a **second project** is created |
| S2, B1 | **Duplicate fields are created.** Jira does not enforce unique custom field names. Seeding must look fields up by name (or a stored ID) before creating |
| S3 | Adds the (new) fields to the new project's screens: 2xx |
| S4 | **409** "An issue type with this name already exists" |
| A1 | **400** "Status name "TSPK Triage" already in use", for each status |
| A2 | Fails without A1's IDs; a direct retry would be 400 "Status name … already in use" (seen in the asApp runs) |
| A3 | **400** "A workflow scheme with the name 'TSPK Refund scheme' already exists" |
| A4 | **204 even with no workflow scheme ID** in the body. This silently succeeds; never call it without the ID |
| A5 | Fails: "no transition Finance approval". The new project is on the template workflow |
| B2, R1 | 2xx |

So seeding is **not idempotent by itself**. M2-04's resume and adopt logic must find existing
objects by name or tag (statuses, workflow, scheme, issue type, fields, project), reuse them, and
create only what is missing.

## Teardown: what cannot be deleted

- **Nothing created by A1–A4 or S1–S4 is left.** After every T1, the searches return 0 TSPK
  projects, fields, statuses, workflows, workflow schemes and screens, and `GET /project/{key}` is
  404. Projects are deleted with `enableUndo=false`, so they never sit in the trash.
- **Issues cannot be deleted one by one as the admin:** `DELETE /issue/{key}` returns 403 ("You do
  not have permission to delete issues in this project"). The business template's permission scheme
  does not grant Delete issues. Deleting the project removes them.
- **Custom field deletion is asynchronous.** `DELETE /field/{id}` returns 200 with a task
  (`ENQUEUED`/`RUNNING`), not 204. A verification right after can still see the field; ours, about
  20 s later, saw none.
- **The order matters:** projects first, then workflow schemes, then workflows, then statuses; then
  screen schemes, screens and field configurations; then fields and issue types. T1 needed four
  resolver calls (about 15 s, 43 calls).
- Not checked: project roles, avatars and audit-log entries (Jira keeps an audit record of every
  creation and deletion).

## asApp

- **Every admin step also succeeds `asApp()`** with the same scopes: project, fields, screens, issue
  type, statuses, workflow, scheme, issues, changelog and teardown. This contradicts the
  expectation (403 on admin endpoints) in the kickoff research. In runs 1–3, asApp A2 failed
  because of two bugs in the spike's asApp variant, not the platform:
  - the status names in the workflow body lacked the asApp suffix
  - the suffix was stripped from inside "Finance **app**roval"
- After both fixes (the third deploy), `A2.asApp.run4.json` returns 200, and all asApp steps pass in run4.
- **What this means:** M2-04 can run the seeding steps in a queue consumer `asApp()` (no user
  context, 55 s per invocation) instead of chaining resolvers as the user. This was measured on one
  dev site; M2-04 should keep the `asUser()` path working as a fallback.

## Limits of this recon

- One site (a Rovo-enabled developer site), one admin, one template (business, company-managed).
- Sequential calls only; parallel seeding throughput is not measured.
- Durations are wall time inside the resolver, including Forge's egress to Jira.
