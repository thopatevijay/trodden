# Team field setting, live (ADR-0033, PR #115)

Measured on **2026-12-16** on the development environment, build **12.7.0** (deployed 07:15 UTC from
`feat/team-field-setting-15-12-2026` after merging `origin/main` 507df0a). The non-sample project is
**TRODJR** (id 10214, classic software, Task = work type 10002). Everything below is project keys and
IDs, field IDs, counts, times (UTC) and the app's own log lines. The screenshots in `team-field-live/`
are cropped to the app iframe: no names, avatars or emails.

The check ran in two passes:

- **Pass 1:** the account was a Jira admin but not a TRODJR project admin
  (`mypermissions`: `ADMINISTER: true`, `ADMINISTER_PROJECTS: false`). The set path was out of reach.
- **Pass 2:** the owner added the account to TRODJR's Administrators role
  (`ADMINISTER_PROJECTS: true`), and the set path ran end to end.

## Result

| Check | Result |
|---|---|
| "TRODJR Team" (`customfield_10888`, single select) exists, and resolved items carry it | PASS |
| Read-only section for a user who is neither project admin nor owner (no field list read) | PASS (§2) |
| Set: choose TRODJR Team and save; the setting survives a reload | PASS (§3) |
| The UI offers only single-select and radio fields | PASS (§4) |
| Re-run: steps carry team names, and counts are identical to the unset run | PASS (§5) |
| Approve v1; MCP `get-approved-procedure` and `check-case` carry the team on each step | PASS (§6) |
| Clear: `teamField.savedNone` copy and the `teamField.current.none` line | PASS (§7) |
| `GET /rest/api/3/field` never comes from team-field code on discovery or agent reads | PASS (§8) |
| The sample (TROD) shows the sample default, the badge and the note, and is unchanged | PASS (§9, pass 1) |
| A second, non-admin user | Unavailable (P-18), §10 |

## 1. The field exists and resolved items carry it

Read as the user (same-origin GET):

- `GET /rest/api/3/field/search?id=customfield_10888` → "TRODJR Team",
  `com.atlassian.jira.plugin.system.customfieldtypes:select`.
- JQL `project = 10214 AND statusCategory = Done AND cf[10888] is not EMPTY` → **60** items, all Task.
  That is all 60 resolved TRODJR items.

## 2. Read-only, as a Jira admin who is not a project admin (pass 1, screenshot 01)

- The section shows `teamField.current.none` and then `teamField.readOnly` ("Only a project admin or a
  procedure owner can change this."). There is no select and no Save.
- The read-only view made **no** `teamField.options` call: the log shows `teamField.get` only (264 ms).
- The bridge-level `not_found` checks were not run, because the Custom UI iframe is cross-origin to the
  automation and it cannot call `invoke`. `src/handlers/resolvers/teamField.test.ts` covers them.

## 3. Set, and survive a reload (pass 2, screenshots 05, 06)

- Before: "No team field is chosen, so steps show "Team not recorded"." The select read "No team field".
- I chose **TRODJR Team** and saved (`teamField.set`, ok, 666 ms):
  - the current line became `teamField.current.setting`: "Steps take their team from a field chosen for
    this project.";
  - the success message was `teamField.saved`: "Saved. The next "Find the procedure" run uses this field."
- After a full page reload, the select still shows TRODJR Team with the `current.setting` line
  (`teamField.get` ok, then `teamField.options` ok, 445 ms).

## 4. What the select offers

`teamField.options` applies `TEAM_FIELD_TYPES` to one `GET /rest/api/3/field`. I applied the same filter
as the user to that same response. Of 344 fields, **36** are offered, all custom `select` (34) or
`radiobuttons` (2, one of them Kudos Type):

Access Level, Account type, Asset Status, Category (×2, told apart by ID), Change reason, Change risk,
Change type, Company Value, Create Tasks, Disposal method, Employee Equipment Needed, Employment type,
Horizon, Idea archived, Impact, Investigation reason, Kudos Type, Legal Request Topic, Legal
Revew Topic, Maintenance type, Office Setup, Pending reason, Platform, Product area, Roadmap, Security
Badge, Severity, Size, Source, Stage, Team, Team (Jira Align), Theme, TRODJR Team, Urgency.

Not offered: the site's 11 `multicheckboxes` fields, 4 `multiuserpicker` fields, `labels`, number,
date, text and Assets object fields. The native select's popup can't be captured by the automation. The
UI list is the resolver's output, and `TeamFieldSetting.test.tsx` covers rendering it. The server's
`bad_field_type` refusal for multi-checkbox, user picker, labels, cascading, number and `assignee` is
covered by `teamField.test.ts`; it was not called live.

## 5. Re-run with the setting, compared with the unset run (screenshots 02, 07, 08)

| | Unset (pass 1) `756d97d2…` | Set (pass 2) `23b5a9a1…` |
|---|---|---|
| `collect` | cases 60, steps 4, jiraCalls 3 | cases 60, steps 4, jiraCalls 3 |
| Backlog | 60 of 60 · Team not recorded | 60 of 60 · **Triage team** |
| Selected for Development | 60 of 60 · Team not recorded | 60 of 60 · **Engineering team** |
| Path split, owner decides: In Progress | 30 of 60 · Team not recorded | 30 of 60 · **QA team** |
| Other cases | 30 of 60 | 30 of 60 |
| Done | 60 of 60 · Team not recorded | 60 of 60 · **QA team** |
| Exceptions / outliers | none / none | none / none |
| `changelog_bulk` | 342 objects, 343 points | 642 objects, 643 points |
| `label` LLM call | 1080 in / 109 out | 1084 in / 109 out |

- Steps, the branch and every count are identical. Only the team line differs.
- The earlier draft still shows "Team not recorded": stored runs are not rewritten.
- With the setting, the changelog read also returns the TRODJR Team history. That adds about 300 points
  on this project: 643 vs 343 for this call, and 1,055 vs 755 for the whole run (fields 345 + search 61 + changelog + statuses 6).

## 6. Approve v1, then the agent reads (MCP)

- **Approve:** "Approve v1" (4 steps, 1 split, 0 exceptions; "You, as a project admin")
  → `procedure.approve` ok, 959 ms. The page shows Approved v1.
- **`list-procedures`** (`projectKey: TRODJR`) → "Task", work type 10002, v1.
- **`get-approved-procedure`** (`TRODJR` / `10002`) → each step carries its team **name**, not an option
  ID: Backlog (Triage), Selected for Development (Engineering), In Progress (QA, owner decides, 30 of 60),
  Done (QA).
- **`check-case`** (`TRODJR-1`) → completed Backlog (Triage), Selected for Development (Engineering) and
  In Progress (QA); now Done (QA); `workflowChanged: false`.
- **Agent-read Jira calls:**
  - `get-approved-procedure`: 3 calls (`project`, `permissions_check`, `other`), 6 points.
  - `check-case`: 3 calls (`issue` ×2, `other`).
  - Neither made a `fields` call.

## 7. Clear (screenshot 09)

I chose "No team field" and saved:

- the success message was `teamField.savedNone`: "Saved. The next "Find the procedure" run shows "Team
  not recorded".";
- the current line went back to `teamField.current.none`: "No team field is chosen, so steps show "Team
  not recorded".".

Both strings match `static/ui/src/i18n/en.json`. The setting is left **cleared**.

## 8. Points: where `GET /rest/api/3/field` ran

From `forge logs -e development`, filtered to `teamField` and `endpoint: fields`:

- **Team-field code** (`src/adapters/jira/team-fields.ts`) runs only behind `teamField.options`: on TROD
  in pass 1, and on TRODJR in pass 2 after the role was granted. `teamField.get` makes no Jira call.
- **Discovery** makes one `GET /rest/api/3/field` per run (`flow: discovery`, 344 objects, 345 points),
  with or without the setting. This is the existing M2-02 `attributeFields` call in
  `discovery-collect.ts` (decision-rule candidates), unchanged from `origin/main`. `projectTeamField`
  reads one KVS key.
- **Agent reads** (§6): no `fields` call.

## 9. TROD, the sample (pass 1, screenshots 03, 04), read-only

This was measured before the later reseed, when TROD was project 10258 at v4:

- the "Sample data" badge and the note under the lead;
- "Steps take their team from the sample's default Team field.";
- the select read "Sample default (Team)" and Save was disabled;
- steps carried the sample teams (Support team; Finance approvals team on Amount > 500).

Nothing was saved, approved or re-run on TROD. Pass 2 did not touch TROD.

## 10. A second, non-admin user

Unavailable: the site has no second user (P-18). Pass 1 shows the browse-only UI state, from an account
that was not a TRODJR project admin. The resolver rules are covered by `teamField.test.ts`.

## 11. Spend

Two label calls on Claude Haiku 5.5 ($0.50 / 1M input, $2.50 / 1M output; `docs/evidence/llm-cost.md`):

| Run | Tokens | Cost |
|---|---|---|
| 1 (unset) | 1080 in, 109 out | $0.00081 |
| 2 (set) | 1084 in, 109 out | $0.00081 |
| **Total** | | **$0.0016** (budget $0.02) |

## 12. Site state after the check

- **TRODJR team-field setting: cleared.**
- TRODJR Task: **Approved v1**, which carries teams, with no owner assigned.
- The account is in TRODJR's Administrators role (granted by the owner for this check).
- TROD: untouched.
