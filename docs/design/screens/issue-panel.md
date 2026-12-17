# Issue panel

Jira module: `jira:issuePanel` (Custom UI), with a display condition so it only appears on work
types that have a procedure (ADR-0010). First built in M2-12; see *Delivery* below for what later
tickets add.

## Delivery (which ticket builds what)

| Part | Ticket |
|---|---|
| Header and status, Now / Next with the evidence count, the because line (categorical: `issuePanel.next.becauseIs`), owner decides, the step list, the agent-read line (latest read), workflow changed, no approved version, retired, not started, last step, Partial, loading, error, not found | M2-12 |
| Drift badge (`status.driftOpen`) | M3-04 |
| Resolved: `issuePanel.resolved.*` (conformance) | M3-03 |
| Kill switch (`issuePanel.paused`) | the ticket that adds the agent kill switch |
| Refresh when Jira reports the issue changed (`JIRA_ISSUE_CHANGED`), the kill-switch notice (`issuePanel.paused`), core icons on the badges and the evidence count, the visible "Current step" tag | M4-07 |
| Team lines (`path.team`), the evidence popover, `issuePanel.viewProcedure`, `issuePanel.reads.more`, up to 3 reads, `issuePanel.empty.action` / `issuePanel.unknown.action` | not built yet: BL-01 7667467883 (open items 1–4) |

Until the evidence popover ships, the evidence count is a plain, non-interactive count (`chart-bar`
icon, tabular figures) at every width, not a button: the 44 px evidence button and the "View procedure"
button in the 375 sketch below arrive with the popover and the verified route (BL-01 7667467883). The
only interactive stop is Try again (error and Partial). The 2-column layout starts at a panel width of 760 px.

## Purpose and the one job

Put the approved procedure where the work happens. **The one job:** tell whoever is on this item
which step it is at and what comes next, and show that agents read the same approved version.

## Users

- **Team member / new joiner** (primary): what to do next on this item.
- **Agent builder:** proof that the agent read v1, and when.
- **Hackathon judge:** sees "Rovo agent read v1 at 10:42" next to the agent's answer.

## Storyboard

- **2:15**: Trodden's agent answers in Rovo Chat; the issue panel on the same refund shows
  "Approved v1", "Step 2 of 5", the next step (legal check, because Amount is over 500), and
  "Rovo agent read v1 at 10:42".

## Layout

The panel renders inside the issue view's main column. Its own width, not the window's, drives the
layout (container query on the panel root).

### 1440 (`lg`; panel about 600 to 760 px wide)

```
Trodden procedure                                   [Approved v1]
┌──────────────────────────────────────┬──────────────────────────┐
│ Now: step 2 of 5                     │ Agents                   │
│ Check refund policy                  │ Rovo agent read v1 at    │
│ Support team                         │ 10:42                    │
│                                      │ MCP client read v1 at    │
│ Next                                 │ 10:45                    │
│ Legal check            12 of 12      │                          │
│ Legal team                           │ [Drift: 1 open alert]    │
│ Because Amount is 720 (> 500)        │ View procedure           │
└──────────────────────────────────────┴──────────────────────────┘
```

- Two columns: 2fr / 1fr, gap `space.300`. Left: current step (`issuePanel.now`, label `h3`, team),
  then next step(s) with evidence badge and the reason the branch applies
  (`issuePanel.next.because`). Right: up to 3 latest agent reads for this item, the drift badge if
  the procedure has open alerts, and `issuePanel.viewProcedure`.

### 768 (`sm`; panel about 480 to 700 px)

One column: status badge row, then "Now", "Next", then "Agents" as a compact list. Same content.

### 375 (`xxs`; narrow panel or phone browser)

```
Trodden procedure
[Approved v1]
Now: step 2 of 6
Check refund policy
Support team
Next
Legal check
[ 12 of 12 cases               ]  44 px
Because Amount is 720 (> 500)
Rovo agent read v1 at 10:42
[ View procedure               ]  44 px
```

Padding `space.200`; agent reads limited to the latest one, with `issuePanel.reads.more` linking to
history.

## Components

Status pattern (approved, drift open, workflow changed, no approved procedure), version pill,
evidence badge and popover, error block, `@atlaskit/skeleton`, `@atlaskit/heading`, `@atlaskit/link`.

## States

| State | When | What shows |
|---|---|---|
| **No procedure** | the work type has no procedure | Panel is hidden by the display condition; nothing renders. (The agent says "No approved procedure"; see `home.md` 2:55.) |
| **Loading** (p95 ≤ 2 s budget) | first render | Title and 3 skeleton lines appear immediately (first paint target under 300 ms after the iframe loads). The procedure fetch has a 2 s p95 budget; if it is not back at 2 s, `common.loading.slow` replaces the skeleton caption. At 8 s the request times out into the error state. No spinner. |
| **Empty: no approved procedure** | a procedure exists, but no version is approved | `status.noApproved` and `issuePanel.empty.body`. Owner/admin also see `issuePanel.empty.action` (opens the draft). |
| **Unknown status** | the item is in a status the version doesn't include | `status.workflowChanged` and `issuePanel.unknown.body` with the status name (resolved now). Next step is not guessed. Link `issuePanel.unknown.action` for owner/admin. Never shown as drift. |
| **Not started / finished** | status before the first step, or resolved | `issuePanel.notStarted` with the first step as "Next"; or, when resolved, `issuePanel.resolved.followed` / `issuePanel.resolved.deviated` / `issuePanel.resolved.notChecked` (checked only if resolved after approval). |
| **Owner decides** | the next split has no rule | Next shows the owner-decides marker (the "?" icon and `path.branch.ownerDecides` as a subtle lozenge, the same marker as on the grouped row and on a row ahead), one subtle `path.branch.ownerDecidesBody` line, then each arm with its "taken of reached" count; no "because" line. When the arms don't add up to the cases that reached the split, `issuePanel.split.others` says where the rest went, from the version graph ("11 others went to Finance approval"). |
| **Owner decides, later** | an owner-decides step sits further ahead (after the next step, e.g. after a rule step) | Its own flat row (no regrouping between neighbouring steps), with the owner-decides marker and both arms on one line led by its decision point (`issuePanel.decides.after`), each counted there from the version graph, in the evidence-badge style: "After Finance approval: Legal review 2 of 11 cases `issuePanel.decides.or` Refund issued 9 of 11 cases". Accepted activities sit straight under the step label, before the arms line. It becomes the split above once it is next. A rule step's count is its condition's cases ("11 of 11"), as served. |
| **Doesn't apply** | a rule step whose condition doesn't hold for this item (and it never went through it) | A muted row: the step name and `issuePanel.step.notApplies` with the item's own value ("Doesn't apply (Amount is 50)"; `issuePanel.step.notAppliesEmpty` when the field is empty), so every one of the served "y" steps is accounted for. Never "Next". |
| **Agent reads: none** | no audited read for this item | `issuePanel.reads.none`. |
| **Partial** | procedure loads, agent reads fail | Procedure shows; Agents section shows `issuePanel.reads.error` with `common.retry`. |
| **Error** | procedure fetch fails or times out | Compact error block `issuePanel.error.title`, `issuePanel.error.body`, `common.retry`. |
| **Success** | loaded | As in the layouts. |
| **Kill switch on** | admin paused agents | Small information message `issuePanel.paused` above "Agents". |

**Step count (owner decision, #118).** "Now: step x of y" always uses the served procedure: x is the current step's number and y the version's step count, exactly as MCP, `skill.md`, check-case and the agent number them (6 for the sample v2). A pending owner choice (grouped into one row) or a rule step that doesn't apply to this item never lowers y, so the step list can have fewer rows than y.

**Accepted activities.** Under a done or current step: `accepted.line` ("Also done …"); under a step still ahead: `issuePanel.accepted.usually` ("Usually also done …"). The version surfaces keep "Also done". The line starts at the step label's text start.

Agent reads show surface, version and time (viewer time zone), never who asked, unless "Show names"
is on (`issuePanel.reads.onBehalf`). No durations.

## Interactions and keyboard

- Tab order: status badge (link to the procedure) → next step's evidence badge → agent-read link (to
  history) → drift badge → `issuePanel.viewProcedure`.
- Links open the project page view inside Jira (same tab); work-item links in evidence open a new
  tab.
- The panel does not poll. It refreshes when Jira reports the issue changed (`view.refresh` events)
  and when the user presses `common.retry`.

## Copy

| Key | English |
|---|---|
| `issuePanel.title` | Trodden procedure |
| `issuePanel.now` | Now: step {current, number} of {total, number} |
| `issuePanel.next` | Next |
| `issuePanel.next.because` | Because {field} is {value} ({operator} {threshold}) |
| `issuePanel.next.becauseIs` | Because {field} is {value} |
| `issuePanel.next.otherwise` | If not: {step} |
| `issuePanel.next.last` | This is the last step. |
| `issuePanel.steps` | Steps in v{version} |
| `issuePanel.step.done` | Done |
| `issuePanel.step.current` | Current step |
| `issuePanel.step.upcoming` | Upcoming |
| `issuePanel.step.skipped` | Not done yet |
| `issuePanel.step.unnamed` | Status {id} |
| `issuePanel.agents` | Agents |
| `issuePanel.reads.item` | {surface} read v{version} at {time} |
| `issuePanel.reads.itemDate` | {surface} read v{version} on {date} at {time} |
| `issuePanel.reads.onBehalf` | for {name} |
| `issuePanel.reads.none` | No agent has read the procedure for this item. |
| `issuePanel.reads.more` | All agent reads |
| `issuePanel.reads.error` | Couldn't load agent reads. |
| `issuePanel.viewProcedure` | View procedure |
| `issuePanel.empty.title` | No approved version yet |
| `issuePanel.empty.body` | No version is approved for this work type yet, so agents are told there's no approved procedure. |
| `issuePanel.empty.action` | Review draft |
| `issuePanel.unknown.body` | This item is in {status}, which v{version} doesn't include. The workflow may have changed since v{version}. |
| `issuePanel.unknown.action` | Open procedure |
| `issuePanel.notStarted` | Not started yet |
| `issuePanel.resolved.followed` | Resolved. Followed v{version}. |
| `issuePanel.resolved.deviated` | Resolved. Differed from v{version}: {step} skipped. |
| `issuePanel.resolved.notChecked` | Resolved before v{version} was approved, so it isn't checked. |
| `issuePanel.retired.title` | Procedure retired |
| `issuePanel.retired.body` | Agents get no approved procedure until a new version is approved. |
| `issuePanel.notFound.body` | This procedure isn't available, or you don't have access to the project. |
| `issuePanel.error.title` | Couldn't load the procedure |
| `issuePanel.error.body` | Jira didn't respond in time. |
| `issuePanel.paused` | Agent responses are paused by an admin. |

Surface names come from `history.reads.surface.*`. Shared: `status.*`, `evidence.*`,
`path.team`, `path.branch.ownerDecides`, `common.*`.

## Accessibility

- The panel title is an `h2` (Jira owns the page's `h1`); "Now", "Next" and "Agents" are `h3`.
- The step position is text ("step 2 of 5"), not a progress graphic.
- Times use `<time datetime>`; the accessible text includes the date when it isn't today
  (`issuePanel.reads.itemDate`).
- Contrast: in dark mode Jira's issue view uses `elevation.surface`; text 10.6:1, subtle 7.2:1.
- Targets: 44 px at 375; the panel never scrolls horizontally.
- The panel is short by design (at most about 12 lines at 1440), so it doesn't push the issue's
  comments far down.
