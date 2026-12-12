# Drift alert

Opened from the home drift badge, the issue panel, or the procedure header. Built in M3-04.

## Purpose and the one job

Show the owner that recent practice departs from the approved version, with the cases that prove
it, and let them decide what it means. **The one job:** decide: reconfirm the version, revise it, or
mark the cases as an exception.

## Users

- **Process owner** (primary) and **project admin**: decide.
- **Auditor / manager:** reads open and resolved alerts and their outcomes.
- **Hackathon judge:** sees six refunds that skipped the legal check, then the revision to v2.

## Storyboard

- **3:10**: after "Simulate new work", the drift alert appears: "Legal check skipped in 6 of the
  last 10 cases". The owner opens the cases, then chooses "Revise to v2" (continues in
  `draft-review.md` and `approve.md`, ends in `history.md`).

## Layout

### 1440 (`lg`)

```
Procedures / Refund over policy limit / Drift
┌ Alerts ──────────────┬──────────────────────────────────────────────────────┐
│ Open (1)             │ Legal check skipped        [Drift: 1 open alert] v1  │
│ > Legal check        │ 6 of the last 10 cases resolved after v1 was approved│
│   skipped  6 of 10   │ skipped Legal check.                                 │
│ Resolved (2)         │ An alert is raised when the same change appears in 3 │
│   Team lead OK       │ of the last 10 cases.                                │
│   skipped (Revised)  │                                                      │
│                      │ Where it happened                                    │
│                      │ ┃ 1 Request logged                                   │
│                      │ ┃ 2 Check refund policy                              │
│                      │ ╎ 3 Legal check   skipped in 6 of 10                 │
│                      │ ┃ 4 Finance approval                                 │
│                      │                                                      │
│                      │ Cases that skipped it (6)    Cases that followed (4) │
│                      │ TROD-61 Refund for account 4471 ...                  │
│                      │                                                      │
│                      │ What does this mean?                                 │
│                      │ [Reconfirm v1] [Revise to v2] [Mark as exception]    │
└──────────────────────┴──────────────────────────────────────────────────────┘
```

- Left list 280 px: alerts grouped `drift.list.open` / `drift.list.resolved`, each with its title
  and count or outcome. Selected alert uses `color.background.selected` + 2 px left edge.
- Detail column max 760 px: title (`h1`, the deviation), status badge, version pill; summary
  sentence `drift.summary.skipped` (or `drift.summary.added`, `drift.summary.order` by deviation
  kind); threshold line `drift.threshold` in `color.text.subtle`.
- "Where it happened": the approved path in conformance view; the deviating step's path segment is
  dashed with `drift.step.skipped`.
- Cases: `@atlaskit/tabs` with `drift.cases.deviated` and `drift.cases.followed`; each case is an
  issue key link plus summary as plain text. No dates or durations.
- Decision: three buttons in a row (`drift.action.reconfirm`, `drift.action.revise`,
  `drift.action.exception`), each with a one-line explanation under it. None is styled primary:
  the owner's decision is not nudged.

### 768 (`sm`)

The alert list becomes a `@atlaskit/select` at the top (`drift.list.select`) showing the selected
alert; detail below in one column. Decision buttons wrap two-and-one.

### 375 (`xxs`)

The list is its own view; choosing an alert opens the detail with a back link `drift.back`. Decision
buttons stack full width at 44 px, each followed by its explanation line. Case rows are 44 px tall.

## Components

Status pattern (drift open, workflow changed, resolved, exception), version pill, step row
(conformance view), evidence badge (cases), confirm dialog (each decision), error block, empty-state
block, `@atlaskit/tabs`, `@atlaskit/select`, `@atlaskit/textarea` (exception note),
`@atlaskit/flag`.

## States

| State | When | What shows |
|---|---|---|
| **Loading** | first fetch | Breadcrumb renders; list shows 3 skeleton rows; detail shows a skeleton title and path. Past 2 s: `common.loading.slow`. |
| **Empty** | no alerts for this procedure | Empty-state block: `drift.empty.title`, `drift.empty.body` (with checked/followed counts), no action. If nothing has resolved since approval: `drift.empty.noneChecked`. |
| **Open alert** | alert state `open` | Layout above. Decision buttons for owner/admin; others see `drift.readOnly`. |
| **Workflow changed since vN** | a case used a status ID the version doesn't know, or a version's status no longer exists | Not an alert and not counted as drift. Detail shows `status.workflowChanged`, title `drift.workflow.title`, body `drift.workflow.body`, and the list of changes (`drift.workflow.newStatus`, `drift.workflow.missingStatus`, names resolved now). Action for owner/admin: `draft.approved.findAgain`. Affected cases are listed under `drift.workflow.cases`. |
| **Resolved alert** | alert state `reconfirmed`, `revised` or `exception` | Status `status.alertResolved` (or `status.exception`), outcome line `drift.resolved.reconfirmed` / `drift.resolved.revised` / `drift.resolved.exception` with the deciding role and time (viewer time zone); the exception note, if any, as plain text. No decision buttons. Link `drift.resolved.history` for revised. |
| **Deciding** | a decision dialog is submitting | Dialog primary `isLoading`; on success the alert moves to Resolved in place and a flag confirms (`drift.flag.*`). |
| **Partial** | some cases are deleted or not visible to the viewer, or summaries failed | Counts stay as recorded; `evidence.inaccessible` under the case list; `evidence.summariesFailed` if summaries failed. |
| **Error** | alerts fail to load, or a decision fails | Load: error block `drift.error.title`, `drift.error.body`, `common.retry`. Decision: error message inside the dialog (`drift.decide.error`), alert stays open. |
| **Conflict** | someone else decided first | Dialog shows `drift.decide.conflict` with `common.reload`. |
| **Success** | alert loaded | As in the layouts. |
| **No access** | viewer lacks BROWSE | `common.notFound.title`, `common.notFound.body`. |

Conformance is always counts ("6 of the last 10"), never a percentage. Deciders appear as roles.

## Interactions and keyboard

- Tab order: breadcrumb → alert list (arrow keys move within the list, `role="listbox"`; Enter
  selects) → detail title → case tabs (arrow keys between tabs) → case links → decision buttons.
- **Reconfirm v{n}**: confirm dialog `drift.confirm.reconfirm.*`. Keeps v{n}; closes the alert as
  reconfirmed; checking continues.
- **Revise to v{n+1}**: confirm dialog `drift.confirm.revise.*`. Creates draft v{n+1} from v{n} with
  the deviation proposed as a change the owner accepts or dismisses per item (for example "Exclude
  Legal check" with its 6 of 10 cases), then opens `draft-review.md`. The alert closes as revised
  when v{n+1} is approved (`approve.md`).
- **Mark as exception**: confirm dialog `drift.confirm.exception.*` with an optional note
  (`drift.exception.noteLabel`, plain text, max 280 characters). Keeps v{n}; these cases no longer
  count toward this alert.
- Esc closes dialogs; focus returns to the button that opened them.

## Copy

| Key | English |
|---|---|
| `drift.breadcrumb` | Drift |
| `drift.back` | Alerts |
| `drift.list.open` | Open ({count, number}) |
| `drift.list.resolved` | Resolved ({count, number}) |
| `drift.list.select` | Alert |
| `drift.title.skipped` | {step} skipped |
| `drift.title.added` | {status} added |
| `drift.title.order` | {step} done out of order |
| `drift.summary.skipped` | {k, number} of the last {n, plural, one {# case} other {# cases}} resolved after v{version} was approved skipped {step}. |
| `drift.summary.added` | {k, number} of the last {n, plural, one {# case} other {# cases}} resolved after v{version} was approved went through {status}, which v{version} doesn't include. |
| `drift.summary.order` | {k, number} of the last {n, plural, one {# case} other {# cases}} resolved after v{version} was approved did {step} out of order. |
| `drift.threshold` | An alert is raised when the same change appears in {k, number} of the last {n, plural, one {# case} other {# cases}}. |
| `drift.where` | Where it happened |
| `drift.step.skipped` | Skipped in {k, number} of {n, number} |
| `drift.cases.deviated` | Cases that changed ({count, number}) |
| `drift.cases.followed` | Cases that followed v{version} ({count, number}) |
| `drift.decide.title` | What does this mean? |
| `drift.action.reconfirm` | Reconfirm v{version} |
| `drift.action.reconfirmHelp` | The procedure is right. The team should still do this. |
| `drift.action.revise` | Revise to v{next} |
| `drift.action.reviseHelp` | Practice has changed for good. Update the procedure. |
| `drift.action.exception` | Mark as exception |
| `drift.action.exceptionHelp` | These cases were special. Keep v{version} and close the alert. |
| `drift.confirm.reconfirm.title` | Reconfirm v{version}? |
| `drift.confirm.reconfirm.body` | v{version} stays the approved procedure. This alert closes, and new work is still checked against v{version}. |
| `drift.confirm.revise.title` | Revise to v{next}? |
| `drift.confirm.revise.body` | A draft v{next} opens with this change proposed. Agents keep getting v{version} until you approve v{next}. |
| `drift.confirm.exception.title` | Mark as exception? |
| `drift.confirm.exception.body` | v{version} stays the approved procedure. These {count, plural, one {# case} other {# cases}} won't count toward this alert again. |
| `drift.exception.noteLabel` | Note (optional) |
| `drift.exception.noteHelp` | Why these cases were exceptions. Up to 280 characters. |
| `drift.flag.reconfirmed` | v{version} reconfirmed |
| `drift.flag.exception` | Marked as exception |
| `drift.flag.reviseDraft` | Draft v{next} created |
| `drift.resolved.reconfirmed` | Reconfirmed by {role} on {date, date, medium} |
| `drift.resolved.revised` | Revised to v{next} by {role} on {date, date, medium} |
| `drift.resolved.exception` | Marked as exception by {role} on {date, date, medium} |
| `drift.resolved.history` | View version history |
| `drift.workflow.title` | Workflow changed since v{version} |
| `drift.workflow.body` | This is not drift. The Jira workflow for this work type changed, so some cases can't be compared with v{version}. Find the procedure again to include the change. |
| `drift.workflow.newStatus` | New status: {status} |
| `drift.workflow.missingStatus` | No longer in the workflow: {status} |
| `drift.workflow.cases` | Cases not compared ({count, number}) |
| `drift.readOnly` | Only the procedure owner or a project admin can decide. |
| `drift.empty.title` | No drift |
| `drift.empty.body` | {checked, plural, one {# case} other {# cases}} checked since v{version} was approved. {followed, number} followed it, and no change reached the alert threshold. |
| `drift.empty.noneChecked` | No work has been resolved since v{version} was approved. |
| `drift.decide.error` | Couldn't save your decision. The alert is still open. Try again. |
| `drift.decide.conflict` | Someone already decided on this alert. Reload to see the outcome. |
| `drift.error.title` | Couldn't load drift alerts |
| `drift.error.body` | Jira didn't respond in time. Try again. |

## Accessibility

- `h1` is the deviation title; "Where it happened", the cases and "What does this mean?" are `h2`.
- The alert list is a `listbox` with `aria-activedescendant`; each option's name includes its
  status ("Legal check skipped, open").
- The skipped step is identified in text (`drift.step.skipped`), not only by the dashed segment.
- Decision buttons have help text tied by `aria-describedby`.
- Contrast: drift badge 6.0:1 text, 3.3:1 icon (light); 10.5:1 both (dark). Workflow changed 7.8:1
  (light), 7.2:1 (dark).
- Targets: 44 px at 375 for list rows, case rows and decision buttons.
