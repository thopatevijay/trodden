# Components

The shared components every screen is built from. Each names the Atlaskit package to use where one
exists (versions are pinned in M0-07), its states, and its accessibility rules. Colours and spacing
come from [`tokens.md`](tokens.md); every string has a key in [`copy.md`](copy.md). Statuses render
through the status pattern in `tokens.md` §4 (icon + label + colour, built with
`@atlaskit/primitives` `Inline` and `Box`, `radius.small`, the family's badge background).

Icons are `@atlaskit/icon/core/*`. An icon next to visible text gets `label=""`; an icon that is the
only content of a button gets a real label.

---

## 1. Evidence badge and evidence popover

The core of "evidence over decoration". Every step, branch, exception, outlier and SOP gap shows its
count as a badge, and the badge opens the cases behind it.

- **Atlaskit:** badge = `@atlaskit/button` (new `Button`, `appearance="subtle"`, `spacing="compact"`);
  popover = `@atlaskit/popup` (`role="dialog"`, `shouldReturnFocus`, `placement="bottom-start"`).
  Case list inside = plain list with `@atlaskit/link` per case.
- **Badge content:** `evidence.badge` → "9 of 9" in tabular figures, `color.text`, with the
  `chart-bar` icon at 12 px. The word "cases" is in the accessible name, and in the visible text at
  375 where there is room on its own line (`evidence.badgeLong`).
- **Popover content (top to bottom):**
  1. Header `evidence.title` ("9 of 9 cases took this step"), `font.metric.small` for the numbers.
  2. Source line `evidence.source` ("Counted from the event log of 50 resolved cases. Wording does
     not change counts.").
  3. Up to 10 case rows: issue key (link, opens the issue in a new tab) and summary as plain text,
     capped at 80 characters with `common.showMore`. No dates (sample timestamps are seed-time).
  4. If more than 10: `evidence.showAll` button, which expands the list in place (max 500, virtual
     scroll not needed below that).
  5. If some cases are deleted or no longer visible to the viewer: `evidence.inaccessible` with the
     snapshot count kept (ADR-0024). Inaccessible cases are counted but never listed.
- **States:** closed; open; loading case summaries (rows show keys immediately, summaries as
  `@atlaskit/skeleton` lines; keys come with the draft, summaries are fetched as the viewer);
  load failed (`evidence.error`, with Try again; keys and summaries come from one call, so there is no keys-only state); zero cases (badge reads "0 of 31",
  used by "written, never practised"; the popover says `evidence.zero`).
- **Keyboard:** Tab to badge; Enter or Space opens; focus moves to the popover header; Tab walks the
  case links; Esc closes and returns focus to the badge.
- **ARIA:** badge accessible name `evidence.badgeAria` ("9 of 9 cases. Show evidence"),
  `aria-haspopup="dialog"`, `aria-expanded`. Popover `aria-labelledby` its header. Case links carry
  `common.newTab` as visually hidden text.
- **Targets:** badge min 24 x 24 px on desktop; 44 px min height at 375. At 375 the popover becomes a
  full-width bottom sheet (`@atlaskit/modal-dialog`, `width="100%"`), same content.

## 2. Step row

One step of the procedure, on the evidence path.

- **Atlaskit:** `@atlaskit/primitives` `Grid`/`Inline`/`Stack`; `@atlaskit/heading` (size `xsmall`)
  for the label; `@atlaskit/inline-edit` for wording edits; `@atlaskit/dropdown-menu` for row
  actions.
- **Anatomy, left to right at 1440:** path segment (custom SVG, weight from `trodden.path.stroke`) ·
  step number (sequence, `color.text.subtle`) · label (wording) · label-source chip · team ("Finance
  approval team", from the Team field, `path.team`) · evidence badge · row actions. Below the label,
  in meta text: `path.jiraName` ("Jira status: Finance Review"), always present, so the
  deterministic name sits beside any suggested wording (ADR-0012).
- **At 375 and 768:** the row stacks: number and label on line one; chip and team on line two;
  evidence badge on line three (`evidence.badgeLong`). The path stays as a left rail 16 px wide.
- **States:** default; wording edited by the owner (chip becomes `labelSource.owner`, "Edited by
  owner"); excluded by the owner (the row dims to `color.text.subtlest`, shows `path.excluded`, and the path
  segment becomes dashed; no strikethrough); hover and
  focus (`elevation.surface.hovered`); approved, read-only (no actions); conformance view (drift
  screen) adds the skipped count (`drift.step.skipped`).
- **Row actions:** `path.action.editWording`, `path.action.exclude` / `path.action.include`. Counts,
  order and team cannot be edited (they come from the event log).
- **Keyboard:** each row is a `listitem` in an ordered list; Tab reaches the evidence badge and the
  actions menu; the inline edit opens with Enter, saves with Enter, cancels with Esc. Edited wording
  is capped at 80 characters (`path.wordingLimit`).
- **ARIA:** the list is `<ol aria-label={path.listAria}>`. The path SVG is `aria-hidden="true"`; its
  meaning is in the evidence badge text.

## 3. Branch block ("when Amount > 500")

A fork in the path, from a single-attribute decision rule (ADR-0007).

- **Atlaskit:** primitives `Box` with a 1 px `color.border` left edge per arm; `@atlaskit/icon/core/branch`.
- **Anatomy:** header `path.branch.title` ("Path splits"); one arm per outcome. Each arm has a
  condition line `path.branch.when` ("When Amount > 500"), the arm's evidence badge (cases that
  matched the condition and took this arm, e.g. "12 of 12"), then its step rows, indented 24 px. The
  last arm reads `path.branch.otherwise`. Below the header, meta text `path.branch.ruleSource`
  ("Rule from the Amount field, found in the event log").
- **Owner decides:** when no single-field rule explains the split, the condition line is replaced by
  `path.branch.ownerDecides` with the `question-circle` icon (neutral family) and the explanation
  `path.branch.ownerDecidesBody`. Each arm still shows its count. Agents receive "owner decides" for
  this split.
- **Currency:** if the field has a currency, the condition reads "When Amount > 500 USD"
  (`path.branch.whenCurrency`); numbers via `Intl.NumberFormat`.
- **States:** rule found; owner decides; arm with one case (shown, flagged `path.branch.thin`).
- **ARIA:** `role="group"` with `aria-label` = the condition text.

## 4. Exception list

Known detours that are part of the procedure: rework loops from the event log and, only if the
owner accepts them, exceptions suggested from comments.

- **Atlaskit:** primitives list; `@atlaskit/heading` small; per-item accept control (§13) for
  comment-derived items.
- **Item from the event log:** `exceptions.rework` ("Sent back to {status} and redone") with its
  evidence badge ("4 of 50"). Included by default; can be excluded like a step.
- **Item suggested from comments:** label-source chip `labelSource.comments` ("Suggested by LLM from
  comments"), the quote as plain text (max 280 characters, ADR-0012), evidence badge for the cases
  whose comments it came from, and the per-item accept control. Not included until accepted.
- **States:** none (`exceptions.empty`); items present; comment suggestions off
  (`exceptions.commentsOff`, when the setting is off or the LLM is unavailable).
- **ARIA:** `<section aria-labelledby>` with heading `exceptions.title`.

## 5. Outlier list

Paths seen too rarely to be steps. Shown, never hidden (ADR-0007), never part of the procedure.

- **Atlaskit:** primitives list inside an expandable section (`@atlaskit/button` toggle with
  `aria-expanded`), collapsed by default when more than 3.
- **Item:** a short path description `outliers.item` ("{from} then {to}") with its evidence badge
  ("2 of 50"). The path rail shows outliers as dashed side tracks.
- **Copy:** heading `outliers.title`, explainer `outliers.body` ("Seen in too few cases to be a
  step. Not included. Check them in case they matter.").
- **States:** none (`outliers.empty`); collapsed; expanded.

## 6. Label-source chip

Says where a label's wording came from. Never optional on a draft.

- **Atlaskit:** status pattern (primitives) with `@atlaskit/tooltip` for the longer explanation (the
  chip text itself is always visible).
- **Variants:**

  | Variant | Icon | Key → English | Family | Tooltip key |
  |---|---|---|---|---|
  | deterministic | `database` | `labelSource.deterministic` → Jira name | neutral | `labelSource.deterministic.tip` |
  | suggested by LLM | `ai-generative-text-summary` | `labelSource.llm` → Suggested by LLM | discovery | `labelSource.llm.tip` |
  | edited by owner | `edit` | `labelSource.owner` → Edited by owner | neutral | `labelSource.owner.tip` |
  | from comments | `ai-generative-text-summary` | `labelSource.comments` → Suggested by LLM from comments | discovery | `labelSource.comments.tip` |
  | from SOP | `page` | `labelSource.sop` → From your SOP | discovery | `labelSource.sop.tip` |

- **Keyboard and ARIA:** the chip is focusable only to expose its tooltip (`tabIndex=0`,
  `aria-describedby` the tooltip). Height 20 px on desktop; at 375 it is not interactive (tooltip
  text is shown inline under the row instead, so no 44 px target is needed).

## 7. Version pill

The version a thing refers to.

- **Atlaskit:** `@atlaskit/tag` is for removable tags, so use the status pattern (primitives) for
  the static pill and `@atlaskit/link` when it navigates to history.
- **Variants:** current `version.current` ("v2, current"); superseded `version.superseded` ("v1");
  draft `version.draftOf` ("Draft v3"). Success family for current, neutral for others.
- **ARIA:** link text includes the word "version" (`version.aria`).

## 8. Diff row

One change between two versions.

- **Atlaskit:** primitives `Grid`; `@atlaskit/icon/core/add`, `delete`, `edit`, `text`.
- **Kinds:** added (`diff.added`, `add` icon, success family); removed (`diff.removed`, `delete`
  icon, danger family); changed (`diff.changed`, `edit` icon, information family: shows old and new
  side by side, e.g. a condition or an evidence count); renamed in Jira (`diff.renamed`, `text` icon,
  neutral: "Same step. The status was renamed in Jira." with old and new names, resolved at read,
  ADR-0024).
- **Layout:** kind label + icon · step label · before (`diff.before`) · after (`diff.after`). At 375
  before and after stack.
- **ARIA:** each row is a table row in a `<table>` with headers `diff.col.change`, `diff.col.step`,
  `diff.col.before`, `diff.col.after`; the kind is text, never only colour or a +/- glyph.

## 9. Run-progress bar with the current stage

Shows a discovery run as it happens (2 s polling, ADR-0010).

- **Atlaskit:** `@atlaskit/progress-tracker` for the three stages; `@atlaskit/progress-bar` under the
  current stage (determinate while collecting, indeterminate while mining and labelling).
- **Stages (`run.stage.*`):** collecting → `run.stage.collecting` ("Reading resolved work: 32 of
  50"); mining → `run.stage.mining` ("Finding the steps and branches"); labelling →
  `run.stage.labelling` ("Suggesting wording"). Queued shows `run.stage.queued`.
- **States:** queued; each stage active; stage done (tick, `check-circle`); failed at a stage (that
  stage shows `error` icon and the error block below); labelling skipped because the LLM is
  unavailable (`run.stage.labellingSkipped`, neutral, not an error).
- **Live:** an `aria-live="polite"` region announces stage changes only, not each count update. The
  count updates visually every poll.
- **No bare spinner:** the bar always has its stage text.

## 10. Empty-state block

- **Atlaskit:** `@atlaskit/empty-state` with `header`, `description`, `primaryAction`, no image
  (no illustrations, by direction). Width `narrow`. Centred is allowed here only.
- **Rules:** one sentence of what is missing, one sentence of what to do, one primary action (or none
  if the viewer can't act, with who can: "A project admin can create one").
- **ARIA:** header is a real heading at the right level for the page.

## 11. Error block with a next action

- **Atlaskit:** `@atlaskit/section-message` (`appearance="error"` for failures, `"warning"` for
  degraded, `"information"` for neutral notices) with `actions`. Page-wide notices (kill switch) use
  `@atlaskit/banner` only for the kill switch.
- **Rules:** title says what happened; body says why if known and what to do; at least one action
  (`common.retry`, `common.reload`, or a specific next step). Never a raw error code alone; the run ID
  may appear as meta text for support (`error.runId`).
- **ARIA:** `role="alert"` only for errors that appear after a user action; errors present on load
  use a normal region with a heading so they aren't re-announced on every poll.

## 12. Confirm dialog

- **Atlaskit:** `@atlaskit/modal-dialog` (`ModalHeader`, `ModalTitle`, `ModalBody`, `ModalFooter`),
  width `medium` at 1440, full screen at 375.
- **Rules:** title is the action ("Approve v1?"); body lists what will happen; primary button repeats
  the action verb; secondary is `common.cancel`. Destructive actions use `appearance="danger"`.
- **States:** idle; submitting (primary button `isLoading`, other controls disabled, the dialog can't
  be dismissed); failed (error block inside the body, dialog stays open); conflict (see
  `screens/approve.md`).
- **Keyboard:** focus starts on the first focusable element in the body (not the primary button, to
  avoid accidental confirms); Esc cancels unless submitting; focus returns to the trigger.
- **Position (v1.0.4, 2026-12-22):** the dialog opens **level with its trigger**, kept 16 px inside
  the frame, over a scrim that covers the whole frame. Custom UI frames such as `jira:adminPage` grow
  to their content's height, so a dialog centred in the frame can open out of sight; the trigger was
  just pressed, so it is on screen. Width `medium` (600 px) from 768; full width with the content's
  height at 375 (full screen is not possible in a frame taller than the screen). Without a trigger to
  measure, it is centred.

## 13. Per-item accept control

For every item derived from comments or SOP text (ADR-0012). **There is no bulk accept for these
items, on any screen.** "Accept all" does not exist.

- **Atlaskit:** two `@atlaskit/button` buttons in a group: `accept.accept` (default appearance) and
  `accept.dismiss` (subtle). After a choice the group is replaced by a status (`accept.accepted` with
  `check-circle`, success family; or `accept.dismissed`, neutral) and an `accept.undo` link-button.
- **States:** pending (counts toward `accept.pendingCount` in the approve bar); accepted; dismissed;
  saving (button `isLoading`); save failed (inline `accept.saveFailed` with `common.retry`).
- **Keyboard:** each item's buttons are in the tab order; no keyboard shortcut accepts more than one
  item.
- **ARIA:** buttons have item-specific names (`accept.acceptAria`: "Accept: {item}"), so a screen
  reader list of buttons is not a column of identical "Accept"s. State changes are announced politely.
- **Targets:** 44 px min height at 375; 32 px on desktop with 8 px between the two buttons.

---

## Implementation notes (M4-07 spec sync)

Where the build resolves a spec item differently from the Atlaskit package named above, this is the
spec. Each keeps the behaviour, states and accessibility the section asks for.

- **Icons:** `@atlaskit/icon` core glyphs (pinned 38.3.1, Apache-2.0) through the shared `Glyph` and
  `Badge` (`static/ui/src/components/Icon.tsx`). The package ships extracted CSS, so it needs no inline
  styles under the Forge CSP.
- **Section messages (§11):** the shared `Notice` / `Message` render the appearance icon
  (`status-error`, `status-warning`, `status-success`, `status-information`; neutral has none) in token
  CSS. The kill switch uses the shared `KillSwitchBanner` (the `@atlaskit/banner` pattern).
- **Confirm dialog (§12):** the shared `ModalConfirm` (scrim, `aria-modal`, focus trap, Esc unless
  submitting, focus back to the trigger, footer Cancel then the action in DOM and visual order;
  placed level with its trigger from v1.0.4).
  `@atlaskit/modal-dialog` is not installed.
- **Flags:** the shared `FlagHost` / `useFlag` (bottom-left, `check-circle`, Dismiss, 8 s, polite).
- **Skeleton:** the shared `Skeleton` (`color.background.neutral.hovered`, visible in both themes),
  sized per content: line 16 px, row 44 px, step 56 px, block 72 px.
- **Evidence popover (§1):** at 768 and up it is a centred modal dialog rather than an anchored
  `@atlaskit/popup` (not installed); focus starts on its header and Close is the first Tab stop.
- **Run progress (§9):** the three stages with `check-circle` on finished ones and an indeterminate
  bar under them; no "n of N" count while collecting, because `discovery.status` knows the case count
  only after collect.
- **History versions:** a list at every width (no `@atlaskit/select`); the compare control is a native
  `<select>` styled with tokens.

## Copy

| Key | English |
|---|---|
| `evidence.badge` | {n, number} of {total, number} |
| `evidence.badgeLong` | {n, number} of {total, plural, one {# case} other {# cases}} |
| `evidence.badgeAria` | {n, number} of {total, plural, one {# case} other {# cases}}. Show evidence |
| `evidence.title` | {n, number} of {total, plural, one {# case} other {# cases}} took this step |
| `evidence.titleBranch` | {n, number} of {total, plural, one {# case} other {# cases}} matched this condition and took this path |
| `evidence.source` | Counted from the event log of {total, plural, one {# resolved case} other {# resolved cases}}. Wording does not change counts. |
| `evidence.showAll` | Show all {count, plural, one {# case} other {# cases}} |
| `evidence.inaccessible` | {count, plural, one {# case is} other {# cases are}} deleted or not visible to you. {count, plural, one {It is} other {They are}} still counted from when the procedure was found. |
| `evidence.summariesFailed` | Couldn't load case summaries. Case keys are still listed. |
| `evidence.zero` | No case took this step. |
| `common.newTab` | (opens in a new tab) |
| `path.listAria` | Procedure steps |
| `path.team` | {team} team |
| `path.teamUnknown` | Team not recorded |
| `path.jiraName` | Jira status: {status} |
| `path.jiraField` | Jira field: {field} |
| `path.excluded` | Excluded from this version |
| `path.action.editWording` | Edit wording |
| `path.action.exclude` | Exclude from this version |
| `path.action.include` | Include in this version |
| `path.actionsAria` | Actions for step {number}: {label} |
| `path.wordingLimit` | Up to 80 characters |
| `path.branch.title` | Path splits |
| `path.branch.when` | When {field} {operator} {value, number} |
| `path.branch.whenCurrency` | When {field} {operator} {value, number} {currency} |
| `path.branch.whenValue` | When {field} is {value} |
| `path.branch.otherwise` | Otherwise |
| `path.branch.ruleSource` | Rule from the {field} field, found in the event log |
| `path.branch.ownerDecides` | Owner decides |
| `path.branch.ownerDecidesBody` | No single field explains this split, so the procedure leaves it to the owner. Agents are told the owner decides. |
| `path.branch.thin` | Based on one case |
| `exceptions.title` | Exceptions |
| `exceptions.rework` | Sent back to {status} and redone |
| `exceptions.empty` | No exceptions in these cases. |
| `exceptions.commentsOff` | Suggestions from comments are off. |
| `outliers.title` | Outliers |
| `outliers.body` | Seen in too few cases to be a step. Not included. Check them in case they matter. |
| `outliers.item` | {from} then {to} |
| `outliers.toggleShow` | Show {count, plural, one {# outlier} other {# outliers}} |
| `outliers.toggleHide` | Hide outliers |
| `outliers.empty` | No outliers. Every case followed a counted path. |
| `labelSource.deterministic` | Jira name |
| `labelSource.deterministic.tip` | This is the status or field name from Jira. No wording was suggested. |
| `labelSource.llm` | Suggested by LLM |
| `labelSource.llm.tip` | The LLM suggested this wording. The step, its order and its count come from the event log. |
| `labelSource.owner` | Edited by owner |
| `labelSource.owner.tip` | The procedure owner wrote this wording. |
| `labelSource.comments` | Suggested by LLM from comments |
| `labelSource.comments.tip` | Suggested from comments on these cases. Comments can be wrong, so it is not included unless you accept it. |
| `labelSource.sop` | From your SOP |
| `labelSource.sop.tip` | Matched to a sentence in the SOP you pasted. Confirm each match. |
| `version.current` | v{version}, current |
| `version.superseded` | v{version} |
| `version.draftOf` | Draft v{version} |
| `version.aria` | Version {version} |
| `diff.added` | Added |
| `diff.removed` | Removed |
| `diff.changed` | Changed |
| `diff.renamed` | Renamed in Jira |
| `diff.renamedBody` | Same step. The status was renamed in Jira. |
| `diff.before` | Before |
| `diff.after` | After |
| `diff.col.change` | Change |
| `diff.col.step` | Step |
| `diff.col.before` | v{from} |
| `diff.col.after` | v{to} |
| `run.stage.queued` | Waiting to start |
| `run.stage.collecting` | Reading resolved work: {done, number} of {total, number} |
| `run.stage.mining` | Finding the steps and branches |
| `run.stage.labelling` | Suggesting wording |
| `run.stage.labellingSkipped` | Wording skipped. Showing Jira names. |
| `run.stage.done` | Done |
| `run.trackerAria` | Progress of finding the procedure |
| `error.runId` | Run {runId} |
| `accept.accept` | Accept |
| `accept.dismiss` | Dismiss |
| `accept.accepted` | Accepted |
| `accept.dismissed` | Dismissed |
| `accept.undo` | Undo |
| `accept.acceptAria` | Accept: {item} |
| `accept.dismissAria` | Dismiss: {item} |
| `accept.saveFailed` | Couldn't save your choice. |
| `accept.pendingCountShort` | {count, number} pending |
| `accept.pendingCount` | {count, plural, one {# suggestion} other {# suggestions}} not yet accepted or dismissed |
