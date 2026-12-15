# Home (project page)

Jira module: `jira:projectPage` (Custom UI). Built in M1-03; guard and drift badge completed in later
tickets.

## Purpose and the one job

Show, for this project, which work types have an approved procedure, and start finding one.
**The one job:** see where each work type stands and take its next action ("Find the procedure",
"Review draft", "Open drift alert").

It is also the judge's first screen. It explains Trodden in one sentence and makes the sample work
type's next action the most visible thing on the page.

## Users

- **Process owner** (primary): checks status and drift, starts discovery.
- **Hackathon judge:** arrives here after loading the sample; must understand the page unaided.
- **Team member, auditor:** read-only; see what is approved.
- **Project admin:** creates a procedure for a work type and assigns its owner (the owner-assignment
  dialog is specified in `admin.md`).

## Storyboard

- **1:00**: the owner clicks "Find the procedure" on "Refund over policy limit".
- **2:55**: the guard. A work type with no procedure shows "No approved procedure" (the same words
  the agent returns).
- **3:40**: generality. The same table lists every work type in the project; any with enough history
  can be found the same way; those without show "Not enough signal" and say why.

## Layout

### 1440 (`lg`)

```
┌ Procedures ─────────────────────────────────────────────── [Sample data] ┐
│ Trodden finds the procedure your team actually follows in resolved work, │
│ with the cases behind every step. Owners approve it; agents are served  │
│ the approved version.                                                    │
├──────────────────────────────────────────────────────┬───────────────────┤
│ Work type          Status            Owner    Drift  │ How it works      │
│ Work types in this project                           │                   │
│ Refund over limit  [Draft]           You      -      │ 1 Find the        │
│   From 50 resolved cases              [Review draft] │   procedure       │
│ Account closure    [Approved v2]     Finance  [Drift │ 2 Approve it      │
│                                      ops      1 open]│ 3 Agents follow   │
│ Chargeback         [No approved procedure]           │   it; Trodden     │
│                                  [Find the procedure]│   watches drift   │
│ Other work types (no procedure)                      │                   │
│ Task               [No approved procedure]           │                   │
│ Bug                [Not enough signal] 12 resolved   │                   │
│                    items, needs 30                   │                   │
└──────────────────────────────────────────────────────┴───────────────────┘
```

- Page padding `space.400`. Header: `@atlaskit/page-header` with title `home.title`; the sample
  badge sits at the right of the title row when the project is the sample project. Lead sentence
  `home.lead` in `font.body.large`, max `trodden.measure`.
- Main column (fills the width left of the 360 px rail; a table needs more than the 760 px prose
  column): a `@atlaskit/dynamic-table`
  with columns `home.col.workType`, `home.col.status`, `home.col.owner`, `home.col.drift`,
  `home.col.action`. Two groups: procedures first (`home.group.procedures`), then work types without
  one (`home.group.noProcedure`).
- Under the status, meta text gives the evidence base (`home.row.fromCases`) or the reason for "Not
  enough signal".
- Right rail (360 px): "How it works", a numbered sequence (`home.how.*`), plain text. It is a real
  sequence, so numbers are right. Hidden below `md`.
- Primary action per row is a button in the action column; the sample row's action is
  `appearance="primary"`, all others `default`. Only one primary button on the page.

### 768 (`sm`)

- One column, padding `space.300`. The "How it works" rail moves under the table as a collapsed
  section (`home.how.toggle`).
- The table becomes a list of rows (no horizontal scroll): line 1 work type + status badge; line 2
  owner and drift badge; line 3 the evidence meta text; action button right-aligned on line 1.

### 375 (`xxs`)

```
Procedures                [Sample data]
Trodden finds the procedure your team
actually follows in resolved work...

Refund over limit
[Draft]  From 50 resolved cases
Owner: you
[ Review draft                      ]  (44 px, full width)

Account closure
[Approved v2] [Drift: 1 open alert]
Owner: Finance ops
[ Open                              ]
```

- Padding `space.200`. Each row is a block separated by a `color.border` divider; the action is a
  full-width 44 px button. Badges wrap onto a second line rather than truncating.

## Components

Status pattern (`tokens.md` §4) for status and drift badges; version pill; empty-state block; error
block with a next action; run-progress bar (compact, one line: current stage text only, inside the
status cell while a run is active); `@atlaskit/dynamic-table`, `@atlaskit/page-header`,
`@atlaskit/skeleton`, `@atlaskit/button`, `@atlaskit/banner` (kill switch only).

## States

| State | When | What shows |
|---|---|---|
| **Loading** | first fetch | Page title and lead render immediately (static); table shows 3 skeleton rows. If the fetch passes 2 s, `common.loading.slow` appears under the table. No spinner. |
| **Setting up…** | migrations not finished (ADR-0023) | Title, lead, then `common.settingUp` heading with `common.settingUp.body`. Polls every 2 s; switches to the table when ready. No actions shown. After 60 s: error block `home.setupSlow.title` with `common.reload`. |
| **Empty: no procedures yet** | no procedure exists in this project | Empty-state block: `home.empty.title`, `home.empty.body`. Project admin: primary action `home.empty.create` (opens owner assignment, `admin.md`). Others: `home.empty.bodyNoAdmin`, no action. The "Other work types" group still lists every work type as "No approved procedure". |
| **Not enough signal** | a work type has < 30 resolved items or < 3 distinct activities | Row status `status.notEnoughSignal` with the reason as meta text: `home.signal.items` and/or `home.signal.activities`. "Find the procedure" is replaced by the visible reason (not a disabled button). If every work type is in this state, a section message `home.signal.allTitle` / `home.signal.allBody` sits above the table. |
| **No approved procedure** (guard) | procedure exists without an approved version, or no procedure | Status `status.noApproved`. Owner/admin: `home.row.find` action. Others: no action. |
| **Run in progress** | a run is active for a row | Status `status.running` with the stage text from the run (`run.stage.*`); action `home.row.viewProgress`. Polls every 2 s while any row is running. |
| **No access** | viewer lacks BROWSE on the project | Whole page: `common.notFound.title` and `common.notFound.body`. Never names the project owner or procedure. |
| **Error** | the list fails to load | Error block `home.error.title`, `home.error.body`, action `common.retry`. Title and lead still render. |
| **Partial** | the list loads but drift counts fail | Drift cells show `home.partial.drift` (neutral, `question-circle`); a single section message `home.partial.title` with `common.retry` above the table. Statuses and actions still work. |
| **Success** | list loaded | Table as in the layouts. After a run finishes for a row, the row status updates in place; a polite live announcement reads `home.live.drafted`. |
| **Kill switch on** | admin paused LLM and agents | `@atlaskit/banner` `common.killSwitch.banner` at the top. The table still works; "Find the procedure" still runs (deterministic labels only). |

Sample-data note: on the sample project, `common.sampleData.note` is the tooltip of the sample badge
and appears once under the lead at 375. No durations appear on this page.

## Interactions and keyboard

- Tab order: page title (not focusable) → sample badge (tooltip) → table rows in order: work-type
  link → status badge link (drift badge opens `drift.md`; status opens the procedure) → action
  button → right-rail toggle (768 only).
- "Find the procedure" (`home.row.find`): owner or project admin only. Starts a run and opens
  `draft-review.md` in the run-in-progress state. If a run is already active, the action reads
  `home.row.viewProgress`.
- "Review draft" (`home.row.review`): opens `draft-review.md`. "Open" (`home.row.open`) opens the
  approved procedure (draft-review layout, approved read-only variant).
- Drift badge (`status.driftOpen`): opens the newest open alert in `drift.md`.
- Enter activates links and buttons; there are no row-level click handlers that skip the keyboard
  (whole-row click is a convenience that duplicates the work-type link).

## Copy

| Key | English |
|---|---|
| `home.title` | Procedures |
| `home.lead` | Trodden finds the procedure your team actually follows in resolved work, with the cases behind every step. Owners approve it; agents are served the approved version. |
| `home.col.workType` | Work type |
| `home.col.status` | Status |
| `home.col.owner` | Owner |
| `home.col.drift` | Drift |
| `home.col.action` | Next step |
| `home.group.procedures` | Work types in this project |
| `home.group.noProcedure` | Other work types |
| `home.row.fromCases` | From {count, plural, one {# resolved case} other {# resolved cases}} |
| `home.row.find` | Find the procedure |
| `home.row.findAria` | Find the procedure for {workType} |
| `home.row.review` | Review draft |
| `home.row.open` | Open |
| `home.row.viewProgress` | View progress |
| `home.row.noDrift` | No open alerts |
| `home.owner.you` | You |
| `home.owner.team` | {team} |
| `home.owner.assigned` | Owner assigned |
| `home.owner.none` | No owner yet |
| `home.how.title` | How it works |
| `home.how.toggle` | How it works |
| `home.how.1` | Find the procedure. Trodden reads resolved work and shows each step with the cases that took it. |
| `home.how.2` | Approve it. The owner checks the evidence, edits wording and approves a version. |
| `home.how.3` | Agents follow it, and Trodden checks new work against it and flags drift. |
| `home.empty.title` | No procedures yet |
| `home.empty.body` | Create a procedure for a work type and assign its owner. The owner can then find the procedure from resolved work. |
| `home.empty.bodyNoAdmin` | A project admin can create one and assign an owner. |
| `home.empty.create` | Create a procedure |
| `home.signal.items` | {count, plural, one {# resolved item} other {# resolved items}}, needs 30 |
| `home.signal.activities` | {count, plural, one {# distinct status} other {# distinct statuses}}, needs 3 |
| `home.signal.allTitle` | Not enough history yet |
| `home.signal.allBody` | Trodden needs at least 30 resolved items with at least 3 distinct statuses for a work type. An admin can load the sample to try it. |
| `home.setupSlow.title` | Setup is taking longer than usual |
| `home.error.title` | Couldn't load procedures |
| `home.error.body` | Jira didn't respond in time. Your procedures are safe. |
| `home.partial.title` | Drift status couldn't load. Everything else is up to date. |
| `home.partial.drift` | Unknown |
| `home.live.drafted` | Draft ready for {workType} |

Status labels (`status.*`), sample and kill-switch strings are in `tokens.md` §4 and `README.md` §7.

## Team field setting (ADR-0033)

A section under the work-type list (main column), heading `teamField.title` (h2, `group-title`, after
the work-type group h2s). It says which field each step's team comes from. One prose column (max 760 px).

- **Everyone who can browse:** one line for the state in effect: `teamField.current.none`,
  `teamField.current.sample` or `teamField.current.setting`, then `teamField.help` and `teamField.readOnly`
  (muted). No field list is read for them, so no field name is shown.
- **Project admin or a procedure owner in this project:** the same current-state line (it stays while
  the field list loads or fails; when the stored field is missing from the list it reads
  `teamField.current.unavailable`), then a labelled native select (`teamField.label`; 44 px at 375, 40 px
  and max 480 px from 768; long names are clipped with an ellipsis in the closed control, `dir="auto"`),
  then `teamField.help` and `teamField.nextRun` (muted, the select's description), then a
  **default-appearance** `teamField.save` button (full width at 375). Save is disabled until the choice
  differs from the stored one. Options:
  - first, the empty choice: `teamField.option.none`, or `teamField.option.sampleDefault` on the sample
    project;
  - a stored field that is no longer listed (deleted or changed type): `teamField.option.unavailable`,
    with the neutral explainer `teamField.unavailableNote` under the select while it is chosen;
  - then the site's single-select and radio fields by name. Names are untrusted text, shown as text
    (ADR-0012). Two fields with the same name show `teamField.option.withId`.
- Below the button, a polite live region: `teamField.saving` (muted text), then an Atlaskit section
  message with its icon: success `teamField.saved`, or `teamField.savedNone` when the saved choice leaves
  no field in use (cleared, no sample default); error `teamField.refused` or `teamField.saveError`.

**One primary per page.** The page's only primary button is the work-type list's next action
(`home.md` Layout). Save and every "Try again" in this section use the default appearance: the same
`.button` (filled `color.background.neutral`) as the row buttons.

| State | What shows |
|---|---|
| Loading | `teamField.loading` (muted, `aria-busy`) |
| Error | Error section message `teamField.error` with a default `common.retry` button |
| Fields loading / error (owner path) | Current-state line, then `teamField.optionsLoading`, or an error section message `teamField.optionsError` with a default `common.retry` |
| Empty: no allowed field on the site | Current-state line, then an information section message `teamField.empty.title` / `teamField.empty.body` |
| No access | The section is not rendered (the page shows not found) |

A change never rewrites a draft or an approved version: `teamField.nextRun` says so next to the control.

**Sample data badge.** On the live sample project, `listWorkTypes` returns `isSample: true`. The title
row then shows the neutral badge `common.sampleData`, and `common.sampleData.note` (muted) sits directly
under the lead (`space.100`), followed by the lead's usual `space.300` gap before the first group heading.

## Accessibility

- One `h1` (`home.title`); group headings are `h2`. The table has a caption (visually hidden) equal
  to `home.title`.
- Status cells: text first, icon `label=""`. Drift badge link name includes the work type
  (`status.driftOpen` + work type via `aria-describedby`).
- Action buttons have work-type-specific names (`home.row.findAria`), so a list of buttons is
  distinguishable.
- Contrast: all statuses per `tokens.md` §3; meta text `color.text.subtlest` on surface (5.1:1
  light, 5.8:1 dark).
- Targets: 44 px full-width buttons at 375; 32 px buttons at 768 and 1440.
- Focus: 2 px `color.border.focused` ring, never removed. Live updates from polling announce only
  state changes (`home.live.drafted`), at most once per row.
