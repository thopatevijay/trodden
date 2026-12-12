# Approve v1 / vN (dialog)

Opened from the approve bar on `draft-review.md`, and from "Revise to v{n}" on `drift.md` once the
revised draft is reviewed. Built in M2-12.

## Purpose and the one job

Make approval a deliberate act with its evidence in view. **The one job:** confirm exactly what is
being approved, from how many cases, and by whom, then approve it as an immutable version.

## Users

- **Process owner** (primary) and **project admin**: approve.
- **Hackathon judge:** watches v1 get approved, then v2 after drift.
- Everyone else never sees the dialog (no approve bar for them).

## Storyboard

- **1:50**: "Approve v1".
- **3:10**: after the drift alert, "Revise to v2" leads back here as "Approve v2", with the changes
  from v1 summarised.

## Layout

### 1440 (`lg`)

`@atlaskit/modal-dialog`, width `medium` (600 px), `elevation.surface.overlay`.

```
Approve v1?
─────────────────────────────────────────────
What you're approving
  Refund over policy limit
  5 steps, 1 split, 1 exception
  1 Request logged                    9 of 9
  2 Check refund policy               9 of 9
  ...                                 (scrolls)
Evidence
  Found from 50 resolved cases. Steps and counts come from the event log.
Wording
  3 suggested by LLM, 1 edited by you, 1 Jira name
Left out
  2 suggestions you didn't accept
Approved by
  You, as the procedure owner. Recorded with the time.
After you approve
  Rovo agents, MCP clients and skill.md get v1.
  New resolved work is checked against v1.
─────────────────────────────────────────────
                            [Cancel] [Approve v1]
```

- Body sections are `h3`s in `font.heading.xsmall`; values in `font.body`. The step list is compact
  (number, label, evidence count; no chips) inside a scroll area max 240 px with a visible border.
- For a revision (`v2` and later), a "Changes from v{n-1}" section sits first, with up to 5 diff rows
  and `approve.changes.more` linking to the full diff in `history.md`.

### 768 (`sm`)

Same dialog, width `medium`, max height 90 vh; the body scrolls, header and footer stay fixed.

### 375 (`xxs`)

Full-screen modal (`width="100%"`, `height="100%"`). Footer buttons stack: primary on top, then
Cancel, both full width at 44 px. Step list shows label and `evidence.badgeLong` on two lines.

## Components

Confirm dialog (`@atlaskit/modal-dialog`), version pill, diff row (revisions), evidence badge
(read-only counts, no popover inside the dialog), error block, `@atlaskit/flag` for the success
message, `@atlaskit/skeleton`.

## States

| State | When | What shows |
|---|---|---|
| **Loading** | summary fetching after open | Title renders; body sections show skeleton lines; primary button disabled with `approve.loading`. |
| **Empty: nothing to approve** | every step is excluded | Body: `approve.empty.title`, `approve.empty.body`. Primary button hidden; only `common.close`. |
| **Ready** | summary loaded | Layout above. Focus on the first section heading's container (not the primary button). |
| **Submitting** | primary pressed | Primary `isLoading` with `approve.submitting`; Cancel disabled; Esc ignored. |
| **Stale draft conflict** | the guarded insert failed because another version was approved after this draft was based | Body replaced by a warning section message: `approve.conflict.title`, `approve.conflict.body`. Primary becomes `common.reload` (reloads the procedure and the newest version; the owner can then find the procedure again or review). Cancel stays. Nothing was approved. |
| **Not owner or admin** | the server rejects the approval (role changed since the page loaded) | Error section message `approve.forbidden.title`, `approve.forbidden.body`; only `common.close`. The approve bar disappears on close. |
| **Error** | network or server failure | Error section message `approve.error.title`, `approve.error.body` in the body; primary stays `approve.confirm` to try again. Nothing was approved (the insert is all or nothing). |
| **Partial** | approved, but Teamwork Graph publication is pending or not connected | Success flag carries a second line `approve.success.twgPending` or `approve.success.twgNotConnected`. Agents via Rovo, MCP and `skill.md` already get the version. |
| **Success** | version row inserted | Dialog closes. `@atlaskit/flag` (success, `check-circle`): `approve.success.title`, `approve.success.body`, action `approve.success.history`. The page header switches to `status.approved`; focus returns to the page `h1`. |

No durations. The approver is shown as a role ("you, as the procedure owner" in the dialog; "the
procedure owner" or "a project admin" everywhere else). Names only with "Show names" on (ADR-0026).

## Interactions and keyboard

- Opens from `draft.approve`. Focus moves into the dialog; Tab cycles inside it.
- Enter on the primary approves; Esc or Cancel closes without approving (except while submitting).
- On conflict, `common.reload` closes the dialog and reloads the procedure view.
- `approve.changes.more` and `approve.success.history` open `history.md`.

## Copy

| Key | English |
|---|---|
| `approve.title` | Approve v{version}? |
| `approve.section.what` | What you're approving |
| `approve.what.summary` | {steps, plural, one {# step} other {# steps}}, {splits, plural, one {# split} other {# splits}}, {exceptions, plural, one {# exception} other {# exceptions}} |
| `approve.section.evidence` | Evidence |
| `approve.evidence.body` | Found from {count, plural, one {# resolved case} other {# resolved cases}}. Steps and counts come from the event log. |
| `approve.section.wording` | Wording |
| `approve.wording.body` | {llm, number} suggested by LLM, {owner, number} edited by you, {jira, number} Jira {jira, plural, one {name} other {names}} |
| `approve.section.leftOut` | Left out |
| `approve.leftOut.pending` | {count, plural, one {# suggestion you didn't accept} other {# suggestions you didn't accept}} |
| `approve.leftOut.excluded` | {count, plural, one {# step you excluded} other {# steps you excluded}} |
| `approve.leftOut.none` | Nothing |
| `approve.section.approver` | Approved by |
| `approve.approver.owner` | You, as the procedure owner. Recorded with the time. |
| `approve.approver.admin` | You, as a project admin. Recorded with the time. |
| `approve.section.next` | After you approve |
| `approve.next.agents` | Rovo agents, MCP clients and skill.md get v{version}. |
| `approve.next.watch` | New resolved work is checked against v{version}. |
| `approve.next.immutable` | Approved versions can't be edited. Changes become a new version. |
| `approve.section.changes` | Changes from v{previous} |
| `approve.changes.more` | See all changes |
| `approve.confirm` | Approve v{version} |
| `approve.loading` | Preparing summary |
| `approve.submitting` | Approving |
| `approve.empty.title` | Nothing to approve |
| `approve.empty.body` | Every step is excluded. Include at least one step to approve a version. |
| `approve.conflict.title` | This draft is out of date |
| `approve.conflict.body` | v{current} was approved while you were reviewing. Nothing was approved from this draft. Reload to see the latest version. |
| `approve.forbidden.title` | You can't approve this procedure |
| `approve.forbidden.body` | Only the procedure owner or a project admin can approve. Nothing was approved. |
| `approve.error.title` | Couldn't approve |
| `approve.error.body` | Jira didn't respond. Nothing was approved. Try again. |
| `approve.success.title` | v{version} approved |
| `approve.success.body` | Agents now get v{version} for {workType}. |
| `approve.success.history` | View history |
| `approve.success.twgPending` | Teamwork Graph: publishing. |
| `approve.success.twgNotConnected` | Teamwork Graph: not connected. |

Shared: `common.cancel`, `common.close`, `common.reload`, `evidence.badgeLong`, `diff.*`, `status.approved`.

## Accessibility

- `ModalTitle` is the dialog's accessible name; `aria-describedby` points to the "What you're
  approving" summary line.
- Initial focus on the body container (tabIndex -1) so screen readers read the summary before the
  buttons, and Enter does not approve by accident.
- The scrollable step list is focusable (`tabIndex=0`, `role="region"`, named
  `approve.section.what`) so keyboard users can scroll it.
- Conflict and error messages are announced with `role="alert"` (they follow the user's action).
- Contrast: dialog on `elevation.surface.overlay`; text 14.3:1 light, 9.0:1 dark; subtle text 6.1:1
  dark on overlay.
- Targets: 44 px full-width buttons at 375; Atlaskit 32 px buttons elsewhere.
