# 0021. A sample workspace that works on an empty judge site

Status: accepted (2026-12-12, /kickoff Approval 2); amended 2026-12-20 (v1.0.3): twelve cases in flight, not six (see Amendment); amended 2026-12-22 (v1.0.4): transition by target status, permission preflight (see Amendment 2026-12-22)

## Context

Judges' sites have no refund project. The Jira API cannot backdate history or create users. Admin endpoints can 403 when called `asApp`.

## Decision

"Load sample" on the admin page creates a company-managed business project (key chosen at runtime: TROD, TROD2…) as the admin user, plus global fields Amount, Account type and Team. Plan A seeds a workflow with real statuses; Plan B records steps as changes to a "Stage" select field. M0-02 picks the plan. About 50 cases are seeded from a ground truth through the queue. The team comes from the Team field set at each step. Every object is tagged with a seed index, so seeding resumes, a reinstall adopts or deletes, and "Remove sample" cleans up. "Simulate new work" resolves N post-approval cases (some skipping a step) and enqueues their checks. Timestamps are seed-time, so durations are hidden for sample data.

## Alternatives rejected

Asking judges to import a CSV; relying on the site's seeded demo data (it never appears in Teamwork Graph).

## Consequences

The highest-risk ticket; spiked first.

## Update (2026-12-12, M0-02)

**Plan A** is chosen: the sample project gets real global statuses and its own workflow and scheme, and activities are keyed by status ID. Every step returned 2xx as the site admin (`asUser()`) in two clean runs, the changelog carries status IDs, and teardown removes everything. `asApp()` also succeeded on every admin endpoint. Evidence: [`docs/evidence/sample-schema-plan.md`](../evidence/sample-schema-plan.md).

## Update (2026-12-12, M2-04): how the sample is built, resumed, adopted and removed

- **Who calls Jira.** The schema (project, fields, screens, work type, statuses, workflow, scheme) runs **as the clicking site admin** inside `sample.load` / `sample.resume`, with an 18 s budget inside the 25 s resolver. Seeding and removal run **as the app** in the `sample-queue` consumer (M0-02 measured asApp on every step). Scopes: `write:jira-work`, `manage:jira-project`, `manage:jira-configuration`, on top of `read:jira-work` (a major version; production is already major because of M3-07).
- **Lookup before create** (BL-01 7653265516). Global statuses are reused only when this sample created them (see the 2026-12-16 amendment). Fields are reused only when tagged in their description and not removed by an earlier sample. The work type is reused by name, and the workflow and scheme by a name that carries the project key. The scheme assignment is read back, because the PUT answers 204 even without an ID.
- **Tags.** Every issue is created with the label `trodden-sample` and the entity property `trodden.seed = {index, sampleProjectId}` in one call. The project carries `trodden.sample = {projectId, projectKey, schema, objects}`, written after creation and again when the schema is complete.
- **Resumable, with no duplicates.** The `sample` row moves state by compare-and-set UPDATEs. A `sample_case` row per seed index is claimed by primary key before its issue is created, and it records the steps made. A resume starts a new generation. A claim left without an issue is first matched to Jira by `trodden.seed`, and only then taken over. One chain per sample is enforced by the queue's concurrency key (limit 1). A run without a heartbeat for 5 min shows as failed and resumable.
- **Team before each transition** (BL-01 7653265181). Transition IDs are fixed in the workflow we create, so a step costs two calls (PUT Team, POST transition). Six cases ran in parallel per round (BL-01 7653265359); twelve from v1.0.3 (Amendment 2026-12-20).
- **Remove.** The project is deleted only when every item in it carries the label. Deleting it removes its work items, because per-issue deletes are 403 for the admin on the business template (M0-02). After that, only the recorded objects are deleted, in M0-02's order, each idempotent (404 = gone; 400/409 "in use" = left in place and logged). Field deletes are asynchronous, so a removed field ID is never reused.
- **Adopt** (BL-01 7655247624). With no `sample` row, a project named `Trodden sample: refunds (<KEY>)` whose property parses is offered to adopt (if its schema is complete) or delete. Adopt rebuilds the case rows from a JQL search. If creation is refused on a site, the page says so and points to the manual steps in the guide.

## Amendment (2026-12-16): the sample owns every status it uses

**Why.** #114 named two sample statuses `NEW` and `CLOSED`. The seeder reused any global status of the same name, ignoring case, so it took Jira's built-in "New" and "Closed" (status 6). The workflow create call (`POST /rest/api/3/workflows/create`) treats its top-level `statuses[]` as an upsert: an entry with an `id` overwrites that global status's name, category and description. So the dev site's status 6 was stored as "CLOSED" for every workflow that uses it. The M0-02 recordings show this: A2's response returns `description: ""` for the statuses A1 created with a description, and the asApp runs 1–3 were refused only because the new name was already taken (`fixtures/sample-schema/A2.asApp.run1.json`). `name` and `statusCategory` are required in each entry (OpenAPI `WorkflowStatusUpdate`), so an ID cannot be sent alone.

**Decision.**
- **No collisions.** Sample status names never match a built-in or default status, ignoring case: New, Open, To Do, In Progress, Done, Closed, Resolved, Reopened, Backlog, Selected for Development (`RESERVED_STATUS_NAMES`). The statuses are `REQ IN`, `CHK-AMT`, `FIN APPR`, `LEGAL RVW`, `REFUND ISSUED`, `CASE CLOSED` (Done category).
- **Reuse only what the sample created.** A same-name status is reused only when its ID is among this sample's recorded objects (a resume). Any other one is left alone and never recorded: the sample creates `<name> (<KEY>)`, or fails with `status_taken` when that name is taken too.
- **Writes touch only owned statuses.** The workflow payload carries only statuses the sample created or recorded, each with the name and category Jira stores and the sample tag as its description. A status that is not owned stops the call before anything is sent (`foreign_status`).
- **Removal reads before it deletes.** A recorded status is deleted only if it is not a reserved name and is tagged or named as a sample status (now or in an earlier seed). The recorded list can come from the project property, which is user-editable (ADR-0012). Anything else is skipped and logged (`sample_remove_foreign_status`).

## Amendment 2026-12-20 (v1.0.3): twelve cases in flight

A peer tester spent most of about 25 minutes on the guided path waiting for Load sample and Simulate new work. The seed's own round was 28 to 30 s of a 41 to 54 s Load sample on production (`docs/evidence/judge-path-timing.md`). `SEED_CONCURRENCY` goes from 6 to 12.

- **What changes:** only how many cases are in flight. Each case's calls stay sequential (Team before each transition, per-issue write limit untouched). The call count (430 for the 52 cases, 74 for a 10-case batch) and therefore the points are unchanged. Claims, generations, Retry-After requeues and the 2-minute round are unchanged.
- **Measured offline:** a fake clock in Jira round trips (`sample-seed.latency.test.ts`): Load sample 76 → 41 round trips; a 10-case simulate batch 14 → 9 (one wave).
- **Rate:** about 27 calls/s at peak at production's ~0.4 s per round trip, against burst quotas of 200 to 400 (M0-03; 120 parallel GETs drew no 429). A 429 still requeues after Retry-After.
- **Rejected:** more than 12. The critical path of one case (about 13 calls) bounds the gain, and 16 saves 7 more round trips for a third more calls in flight on a judge's site we cannot watch.


## Amendment 2026-12-22 (v1.0.4): transition by target status, and a permission preflight

**Why.** On a peer tester's site, Load sample created the project, the statuses, the fields and the first 12 work items, then the first seed step failed (`sample_seed_failed code=jira_error`, 2026-12-22 09:14 UTC). All 12 items stayed in `REQ IN`. The failing call was the Team `PUT` or the transition `POST` of the first step: `jira_error` stands for any 400, 409 or 5xx, and the log line carried only the code. Two causes fit, and the seeder could not tell them apart:
- **Fixed transition IDs.** The seeder posted transitions 11 … 61 (`TRANSITION_IDS`) without reading them back. They are the IDs sent in the workflow create payload; nothing guarantees that Jira keeps them. A transition that isn't available is a 400.
- **Missing project permissions for the app.** The seeder runs as the app, whose access comes from the `atlassian-addons-project-access` role in the project's permission scheme. A site whose scheme doesn't grant that role *Transition work items* gets an empty transitions list and a 400 on the POST (OpenAPI, Get transitions).

**Decision.**
- **Transition by target status.** Each step looks up the transition whose `to.id` is the step's status ID (`GET /rest/api/3/issue/{id}/transitions`, as the app), then posts that transition. The status ID comes from the stored schema, so the step stays keyed by ID (ADR-0024). The sample workflow's transitions are global, so the lookup is made **once per round per work type** and cached: one extra GET per round, not per issue. A status missing from the cached list is looked up once more on that item before giving up, and the answer is merged into the cache (a site may omit the transition into the item's own status). If no transition reaches the status, the round fails with the named code `no_transition`, logged with the status ID. `TRANSITION_IDS` is kept only to build the workflow.
- **Permission preflight.** Each seed round starts with one `GET /rest/api/3/mypermissions?projectId=…&permissions=…` as the app (scope `read:jira-work`, already held). It checks the project permissions the seeder uses: `BROWSE_PROJECTS` (reads, search), `CREATE_ISSUES`, `EDIT_ISSUES` (Team), `TRANSITION_ISSUES` and `ADD_COMMENTS`. If Jira answers `havePermission: false` for one, the round fails with `forbidden` before any write (a key missing from the answer is not a denial), and the admin page names the missing permission with the fix: grant it to the `atlassian-addons-project-access` role in the sample project's permission scheme, then press Resume. `RESOLVE_ISSUES` is **not** required: the resolution is set by the Done transition's post function, and posting a transition needs only Browse and Transition (OpenAPI, Transition issue). A preflight must never refuse a site that would have seeded.
- **Team only when it changes.** The Team `PUT` before a transition is skipped when the step's team equals the previous step's (Jira records no history for an unchanged value, so the event log is the same). A 400 on the `PUT` is the named code `edit_refused` (the field isn't on the edit screen); a 400 or 409 on the transition `POST` is `transition_refused`.
- **Diagnosable failures.** A failed round logs the HTTP status, the request path as a template (`/rest/api/3/issue/{id}/transitions`: IDs replaced, so no ID beyond the project ID reaches the line) and the keys of Jira's `errors` object (field IDs). Jira's message text is never logged (ADR-0012). The stored error code carries the status or the missing permissions (`transition_refused:400`, `forbidden:transition`), so the page can say "Jira refused a status change (400)".
- **Reuse by name needs the tag.** The workflow and the workflow scheme are reused by name only when their description carries the `trodden-sample` tag, like fields. An untagged object of the same name fails the schema step with `foreign_workflow` and is never written.

**Cost.** Per seed round: +1 `mypermissions` and +1 transitions GET (+1 per status a site leaves out of the first list). Minus every Team `PUT` whose team doesn't change: 104 of the 52-case seed's 208. Offline replay (`sample-seed.latency.test.ts`, one round): Load sample 430 → 328 Jira calls; a 10-case simulate batch 74 → 55 (no preflight there: the sample already seeded). Fewer calls means fewer points (1 per call, plus the few objects a transitions list and a permissions answer return). Concurrency (12), claims, generations, Retry-After requeues and the 2-minute round are unchanged.

**Rejected.** Reading the transition IDs back from the workflow after creating it: it needs `manage:jira-configuration` as the app and the workflows read API, and still misses a permission gap. A transitions GET per item: 46 more calls per Load sample for no extra information, since the transitions are global.
