# 0031. A step's team comes from the sample's Team field; option IDs are named at read time from create metadata

Status: accepted (2026-12-14, M2-GATE fix for BL-01 7688644657 and 7656612560). **Which field** superseded by [ADR-0033](0033-project-team-field-setting.md) (2026-12-15): a per-project setting, with the sample's Team field as the sample's default.

## Context

On the live TROD sample every step of approved v1 rendered `team: null`, and the Legal check condition rendered "Account type = 10701" (an option ID). Both reach the Rovo action, MCP and `skill.md` (one renderer, `src/domain/render/procedure.ts`) and the draft page. The gate needs the agent to name the Finance approvals team and the Legal check.

The mining rule already exists ([ADR-0027](0027-rework-first-pass-traces.md)): a step's team is the most common team field value over each case's first-pass event of that activity, ties broken by ID. `buildCase` takes a `teamFieldId`, but every caller passed `null`, and the changelog adapter read only `status`, so no team ever reached a draft. Nothing said which field is a project's team field. Team values and categorical rule values are option IDs ([ADR-0024](0024-stable-ids.md)), and the agent surfaces only named fields, never options.

## Decision

**Which field.** The team field of a procedure's project is the **Team field the app created for the sample** (`sample.schema_json` → `fields.team.id`, written by the app, parsed by `parseSampleSchema`) when the project is the sample project. Any other project has no team field (`null`, so steps carry no team) until a team-field setting exists. That setting is a later owner decision and out of M2 scope. The field is never picked by its name, and never from the API actor (ADR-0024; a project rule since kickoff).

**Collection (discovery-collect).** When there is a team field, the same `changelog/bulkfetch` asks for `fieldIds: [status, <team>]` (no extra call), and the search includes the team field so its current value is known. The team at creation is the oldest team change's `from`, or the current value when the team never changed. It is recorded at the same instant as the synthetic creation status record, so the first step gets it. `buildCase` and ADR-0027's rule then give `step.team` deterministically, as an option ID, into the draft and the version. The LLM never decides teams or counts.

**Names at read time (ADR-0024).** Option IDs (step teams and categorical condition values) are named **as the reader** when the version is served, never stored:

- **Agent surfaces** (`namesFor`: the action, MCP `get`/`check-case`, `skill.md`): when the version has a team or a categorical value, one `GET /rest/api/3/issue/createmeta/{projectId}/issuetypes/{issueTypeId}?maxResults=200` gives the work type's field names and the `allowedValues` of its custom select and radio fields. Custom field option IDs are unique on a site, so a team is looked up by its option ID. `GET /rest/api/3/field` still runs in parallel while the names budget has room, for fields missing from the create screen. Otherwise the field names come from create metadata. So the names part stays at ≤ 3 calls, and the action at ≤ 5 (M2-09 AC 7).
- **Draft page** (`draft.get`): condition values keep their M2-07 source (`optionNames` from evidence issues). Create metadata is read only when a step has a team, and it also fills any option the evidence did not name.
- **Version history** (`procedure.versions`): create metadata is read only when a version has a team or a categorical value.
- **Issue panel**: unchanged. It shows no team, and it names a categorical value from the item's own field value (1 Jira call, ≤ 2 SQL, M2-12).

Every lookup fails soft. A reader without Create permission, a field missing from the create screen, or a failed call leaves the **ID** showing, never a guessed name.

## Alternatives rejected

- **Store the names in the draft or version at approve time.** No read-time calls are needed then, but this contradicts ADR-0024: a renamed option would keep its old name.
- **Read the changelog's `toString`.** That is the name at the time of the change, not now (ADR-0024), and the changelog adapter reads no display strings (ADR-0012).
- **Pick a field named "Team".** That keys on a name (ADR-0024) and could pick the wrong field.
- **The field-options API** (`/field/{id}/context/{ctx}/option`). It is admin-only, and agents read as the user.
- **One `customFieldOption/{id}` call per option.** Up to six calls per read, over the M2-09 budget.

## Consequences

- Steps carry teams only on the sample project until a team-field setting exists. A real project shows no team, as before ("Team not recorded" on each step). Seen on the M3-11 load project, whose cases set the sample's own Team field: it is still not read there, because the field is chosen per project from the sample's schema, never by sharing a field (BL-01 7707555188). Whether a project admin can choose a team field is an open owner decision.
- A reader who cannot create issues of the work type sees option IDs in the agent text. The read is still allowed. Field names still resolve while the names budget has room.
- The create-metadata response shape is taken from the Jira REST reference and was not recorded live, because the dev site was in use. The M2 gate run checks it live (BL-01 7656612560).
- Versions approved before this change have `team: null`. The gate approves a fresh v1 after a clean reinstall.
