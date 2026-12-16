# 0033. A project's team field is a per-project setting; the sample keeps its schema default

Status: accepted (2026-12-15, owner decision "build it now"). Supersedes the **Which field** part of [ADR-0031](0031-step-team-and-option-names.md); its collection and naming rules stand unchanged.

## Context

ADR-0031 made the sample's own Team field the only team field: `sampleTeamField` returns `null` for every other project, so steps on a real project always show "Team not recorded". It left "a project admin chooses the team field" as an open owner decision. The owner decided on 2026-12-15 to build it.

The constraints are fixed elsewhere: the team comes from a **field**, never the API actor (CLAUDE.md); fields and options are keyed by ID, never name (ADR-0024); option names are untrusted text (ADR-0012); counts and structure come only from the event log (ADR-0008); agent reads must not pay for `GET /rest/api/3/field` again (#110, ADR-0020's design response).

## Decision

**Storage.** One KVS key per project, `settings:project:<projectId>:teamField` → `{ fieldId: "customfield_NNNNN" | null }`, beside the per-procedure settings (`settings:procedure:<id>`, ADR-0026). It holds the field **ID** only, never its name. `null` or no key means "no setting". No SQL, no migration.

**Which field discovery uses** (`projectTeamField`, replacing `sampleTeamField` in `forgePipelineDeps`):

1. the project's setting, when set;
2. else, when the project is the live sample, the sample's Team field from its stored schema (ADR-0031, unchanged, zero configuration);
3. else none (`null`): steps carry no team, "Team not recorded", as today.

**Allowed field types.** A custom **single select** (`…customfieldtypes:select`) or **radio buttons** (`…customfieldtypes:radiobuttons`) field. Their values are option IDs, so the existing pipeline needs no change: the search value parses through `attributeValue` (`{ id }`), the changelog `from`/`to` are option IDs, ADR-0027's majority rule picks the step team, and the agent surfaces, draft page and history already name select/radio options from create metadata (ADR-0031). Refused, with `bad_field_type`:

- **multi-select and checkboxes**: a case can hold several teams, and "the first value" depends on option order, not on the work;
- **labels**: free text, not IDs (ADR-0024), and the changelog stores the joined text;
- **user pickers and the assignee**: a person, not a team (ADR-0026), and close to "the actor" (CLAUDE.md);
- **Atlassian Teams and cascading selects**: different value shapes that ADR-0031's create-metadata naming cannot name. They can be added later with their own ADR.

**Who can change it.** The same rule as "Show names" and "Suggest from comments": a **project admin**, or the **owner of a procedure in this project** (a non-retired `work_procedure` row whose `owner_account_id` is the caller). The project comes only from `req.context`. Every resolver is guarded by BROWSE as the user (ADR-0011); anyone else gets "not found" on the owner-path resolvers and a read-only view.

**Resolvers** (all `guarded('browse')`, registered in `RESOLVERS`, no manifest change):

- `teamField.get` → `{ fieldId, source: 'setting' | 'sample' | 'none', canChange }`. No Jira call beyond the permission check; it never lists fields.
- `teamField.options` → the site's single-select and radio custom fields `{ id, name }`, read **as the user** with one `GET /rest/api/3/field`. Owner path only (a caller who cannot change the setting gets "not found"). Names are untrusted text, rendered as text, capped at 120 characters, never stored.
- `teamField.set { fieldId | null }` → validates the ID shape, then re-reads the field list as the user and refuses a field that is missing or of another type (`bad_field_type`). `null` clears the setting (back to the sample default or none).

**Effect.** The setting is read once per discovery run, when collection starts (one KVS read; the sample fallback is the existing SQL read). It changes only which field the collector asks for, so only the step team annotation changes; steps, branches and counts are identical (tested). A change applies to the **next** discovery run. Stored runs, drafts and approved versions are never rewritten, and the UI says so.

**Points.** `GET /rest/api/3/field` runs only in `teamField.options` and `teamField.set`, which only an admin or owner reaches from the project page. Agent surfaces (`namesFor`, MCP, `skill.md`, the issue panel) and discovery's per-case path make no new call: discovery reads the field values in the same search and changelog bulkfetch as ADR-0031.

**UI.** A "Team field" section on the project page under the work-type list (docs/design/screens/home.md, "Team field setting"): a native select of the allowed fields (its empty choice clears the setting) and a Save button for those who can change it, a read-only line for everyone else. Loading, error, empty (no allowed field on the site), saving, saved and refused states; strings in the catalogue; axe lines in `static/ui/src/test/screens.ts`.

## Alternatives rejected

- **A Jira project entity property.** It is readable by anyone with project Browse through the REST API, and every other Trodden setting is in KVS. One store for settings is simpler.
- **Per procedure (project + work type).** Teams are a project-wide convention, and one choice per project is the smaller UI. A per-procedure override can be added later.
- **Pick a field named "Team".** It keys on a name (ADR-0024).
- **List fields with `GET /field/search` or the field-options API.** The options API is admin-only. `GET /field/search`'s permissions for non-admins aren't recorded on this site yet, and this path runs only for admins and owners, so one `GET /field` is acceptable here.
- **Re-run or re-annotate stored runs on change.** It would change approved versions after the fact, against append-only versions (ADR-0004).

## Consequences

- Real projects can show step teams once an admin or owner chooses a field and runs discovery again.
- An owner of one work type's procedure can change the team field for the whole project. Only the team annotation of later runs changes, and the next approval shows the teams before anyone approves.
- If the chosen field is deleted or changes type later, discovery reads no values for it and steps show "Team not recorded". Nothing fails.
- A select team field that is also a decision-rule candidate stays one (as the sample's Team field already does).
- Option names on agent surfaces still need the field on the work type's create screen (ADR-0031). Otherwise the option ID shows.
