# Team field setting, live (ADR-0033, PR #115)

Measured on **2026-12-16** on the development environment, build **12.7.0** (deployed 07:15 UTC from
`feat/team-field-setting-15-12-2026` after merging `origin/main` 507df0a). The non-sample project is
**TRODJR** (id 10214, classic software); the sample is **TROD** (id 10258). Everything below is project
keys and IDs, field IDs, counts, times (UTC) and the app's own log lines. The screenshots in
`team-field-live/` are cropped to the app iframe: no names, avatars or emails.

## Result

The **set** path (choose TRODJR Team, save, re-run, see team names) was **not exercised live**. The
account used for the check is a Jira administrator but **not a project admin of TRODJR**
(`mypermissions`: `ADMINISTER: true`, `ADMINISTER_PROJECTS: false`), and it owns no TRODJR procedure.
Under ADR-0033 only a project admin or a procedure owner may change the setting, so the section was
correctly read-only. Ownership comes from approving, and approving also needs project admin, so the
account cannot reach either role. Granting the account the TRODJR admin role changes site permissions
and is left to the site owner. The set path is covered by the replay tests (below) until then.

## 1. The field exists and resolved items carry it

Read as the user (same-origin GET):

- `GET /rest/api/3/field/search?id=customfield_10888` → "TRODJR Team",
  `com.atlassian.jira.plugin.system.customfieldtypes:select`.
- JQL `project = 10214 AND statusCategory = Done AND cf[10888] is not EMPTY` → **60** items, all Task.
  This is every resolved TRODJR item (60 of 60); each currently holds the same option.

## 2. TRODJR project page as a Jira admin who is not a project admin (screenshot 01)

- Team field section: "No team field is chosen, so steps show "Team not recorded"." The explainer
  follows, then "Only a project admin or a procedure owner can change this." No select and no Save.
- The read-only view made **no** `teamField.options` call: the log shows `teamField.get` only
  (`outcome: ok`, 264 ms).
- This is the step 7 UI state (browse-only, not an owner). The bridge-level `not_found` checks for
  `teamField.options` / `teamField.set` were not run: the Custom UI iframe is cross-origin to the
  automation, so it cannot call `invoke`. `src/handlers/resolvers/teamField.test.ts` covers them
  (a stranger, a retired owner, an owner from another project and a spoofed payload all get
  `not_found`, with no write and no Jira call).

## 3. TRODJR Task discovery with the setting unset (screenshot 02)

A Jira admin may start discovery (ADR-0011 amendment). Run `756d97d2-adea-40f4-b98a-fce1ea1764fe`:

| Log line | Values |
|---|---|
| `collect` | `outcome: collected, cases: 60, steps: 4, jiraCalls: 3, ms: 1459` |
| `llm_call` (label) | `input_tokens: 1080, output_tokens: 109, attempt: 1` |
| `label` | `outcome: drafted, labelSource: llm, wallMs: 6850` |

Draft: Backlog 60 of 60, Selected for Development 60 of 60, then the path split "Owner decides"
(In Progress, 30 of 60) / "Other cases" (30 of 60), then Done 60 of 60. **Every step shows
"Team not recorded"**. This matches the PR's expected baseline (60 cases, the 30 of 60 In Progress branch)
and is the comparison point for a set run.

## 4. TROD, the sample (screenshots 03, 04), read-only

- Project page: the "Sample data" badge next to "Procedures", and the note under the lead.
- Team field: "Steps take their team from the sample's default Team field." The select reads
  **"Sample default (Team)"** and Save is disabled. Nothing was changed or saved.
- Opening the select ran `teamField.options` (`outcome: ok`, 366 ms) as a TROD project admin.
- "Refund over policy limit" is still **Approved v4**, from 50 resolved cases. Steps carry the sample
  teams (Support team; Finance approvals team on the Amount > 500 branch). Nothing was approved or
  re-run on TROD.

## 5. Non-admin second user

Unavailable: the site has no second user (P-18). The browse-only UI state is shown in §2 by an account
that is not a TRODJR project admin. The resolver rules are covered by `teamField.test.ts`.

## 6. Points: where `GET /rest/api/3/field` ran

`forge logs -e development -n 2000`, filtered to `teamField` and `endpoint: fields`:

- The team-field code (`src/adapters/jira/team-fields.ts`) ran only behind `teamField.options` on TROD.
  `teamField.get` makes no Jira call, and the read-only TRODJR view never asked for options.
- Discovery made **one** `GET /rest/api/3/field` (`flow: discovery, endpoint: fields, objects: 344,
  points: 345`). This is the existing M2-02 `attributeFields` call in `discovery-collect.ts`
  (decision-rule candidates), which is unchanged from `origin/main`. It is not from the team field:
  `projectTeamField` reads one KVS key.
- Agent reads were not exercised: no TRODJR version was approved (§Result).

## 7. Spend

One label call on Claude Haiku 5.5 ($0.50 / 1M in, $2.50 / 1M out; `docs/budget.md`):
1080 × 0.50/1M + 109 × 2.50/1M = **$0.00081**. Budget for the check: $0.02.

## 8. Site state after the check

- TRODJR team-field setting: **never set; it remains cleared**. A TRODJR Task draft (run `756d97d2…`,
  unset baseline) now exists, with no owner.
- TROD: unchanged (Approved v4, sample default).

## Still owed (needs a TRODJR project admin)

PR body steps 2–6 and 9: choose TRODJR Team, then Save, reload, re-run Task, compare with §3, approve,
read via Rovo/MCP, and run the `bad_field_type` refusal. Then step 11 (clear).
