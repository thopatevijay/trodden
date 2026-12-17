# Version history

Opened from the procedure header ("History"), from the approve success flag, and from a resolved
drift alert. Built in M3-05.

## Purpose and the one job

Show every approved version as an audit record: what changed, who approved it (as a role), from how
many cases, and its Teamwork Graph status. **The one job:** answer "which version is current, and
why did it change?" Which version an agent read is on the issue panel (owner, 2026-12-17).

## Users

- **Auditor / manager** (primary): approvals and changes.
- **Agent builder:** which version agents read, through which surface, when.
- **Process owner:** checks the diff after revising.
- **Hackathon judge:** sees v1 and v2 with the diff, and the agent-read record.

## Storyboard

- **2:15**: not shown here. The agent-read proof is the issue panel's line only (`issue-panel.md`);
  the "Agent reads" section below is not built (owner, 2026-12-17).
- **3:10**: after revising, the history shows v2 current, v1 superseded, and the diff between them.

## Layout

### 1440 (`lg`)

```
Procedures / Refund over policy limit / History
History
┌ Versions ───────────────┬─────────────────────────────────────────────────┐
│ ● v2, current           │ v2                                              │
│   Approved by the       │ Approved by the procedure owner on 12 Dec 2026  │
│   procedure owner       │ at 15:04. From 56 resolved cases.               │
│   From 56 cases         │ Teamwork Graph: Published                       │
│ ○ v1                    │                                                 │
│   Approved by the       │ Changes from v1           Compare [v1 v] with v2│
│   procedure owner       │ Change   Step           v1          v2          │
│   From 50 cases         │ Removed  Legal check    when > 500  -           │
│                         │ Renamed  Refund issued  Paid out    Refund issued│
│                         │ in Jira                                          │
│                         │                                                 │
│                         │ Agent reads (last 90 days)  [not built]         │
│                         │ Rovo agent   v1   12 Dec 2026 10:42   TROD-48   │
│                         │ MCP client   v1   12 Dec 2026 10:45   -         │
└─────────────────────────┴─────────────────────────────────────────────────┘
```

- Versions list 280 px: a vertical sequence (newest first), each item with version pill, approver
  role, `history.version.fromCases`. The connector line between items reuses `trodden.path.color`
  at 2 px (a sequence, so a line is right).
- Detail column max 760 px: `h2` version, `history.detail.approved` (role, date and time in the
  viewer's time zone), `history.detail.fromCases`, Teamwork Graph status (status pattern:
  `status.connected` as `history.twg.published`, `history.twg.pending`, `status.notConnected`, or
  `history.twg.notPublished` with its reason, ADR-0025).
- Diff section: `@atlaskit/select` "Compare" picking the base version; a table of diff rows.
- Agent reads: **not built; accepted by the owner on 2026-12-17** (BL-01 7693044622, M4-08). The
  issue panel's agent-read line (`issue-panel.md`, `AgentReadLine`) is the one place agent reads
  show, and it uses the `history.reads.*` keys, which stay. The table sketched above (surface,
  version, time, work item; reader only with "Show names" on) is kept for the record only.

### 768 (`sm`)

Versions list becomes a horizontal `@atlaskit/select` (`history.version.select`) above the detail.
The diff table keeps its columns; the work-item column hides first.

### 375 (`xxs`)

Single column. Version select at top (44 px). Diff rows stack: change kind and step on line one,
before and after on lines two and three, each labelled.

## Components

Version pill, diff row, status pattern (Teamwork Graph status), empty-state block, error block,
`@atlaskit/select`, `@atlaskit/dynamic-table`, `@atlaskit/breadcrumbs`, `@atlaskit/skeleton`.

## States

| State | When | What shows |
|---|---|---|
| **Loading** | first fetch | Breadcrumb and title render; list and detail show skeletons. Past 2 s: `common.loading.slow`. |
| **Empty** | no approved version yet | Empty-state block `history.empty.title`, `history.empty.body`, action `history.empty.action` (opens the draft) for owner/admin. |
| **Only v1** | exactly one version | v1 detail, no compare select; the diff section shows `history.onlyV1`. |
| **Diff with renamed status** | a status used by both versions was renamed in Jira | Diff row kind `diff.renamed` with `diff.renamedBody`; before and after show the old and new names (names resolved at read; the step is the same status ID, so it is not counted as a change). |
| **Agent reads** | not built (owner, 2026-12-17) | Nothing on this screen; the issue panel shows the agent-read line, or `history.reads.empty`. |
| **Partial** | versions load but the Teamwork Graph status fails | Versions and diff show; the failed section shows an inline error block `history.twg.error` with `common.retry`. |
| **Error** | versions fail to load | Error block `history.error.title`, `history.error.body`, `common.retry`. |
| **Success** | loaded | As in the layouts. |
| **No access** | viewer lacks BROWSE | `common.notFound.title`, `common.notFound.body`. |

Times are events (approval, agent read), shown in the viewer's time zone; no durations. Approvers
and readers are roles by default ("the procedure owner", "a project admin", "a user"); names only
with "Show names" on (ADR-0026). Agent-read rows older than 90 days are gone, and the screen says so
(`history.reads.retention`).

## Interactions and keyboard

- Tab order: breadcrumb → versions list (arrow keys within, Enter selects) → detail → compare select
  → diff table.
- Selecting a version updates the detail in place and the URL (deep-linkable, so the issue panel can
  link to "v1").
- The compare select lists every other version; default is the previous version.

## Copy

| Key | English |
|---|---|
| `history.title` | History |
| `history.breadcrumb` | History |
| `history.versions` | Versions |
| `history.version.select` | Version |
| `history.version.approver` | Approved by {role} |
| `history.version.fromCases` | From {count, plural, one {# case} other {# cases}} |
| `history.detail.approved` | Approved by {role} on {date, date, medium} at {date, time, short} |
| `history.detail.fromCases` | From {count, plural, one {# resolved case} other {# resolved cases}} |
| `history.twg.label` | Teamwork Graph: |
| `history.twg.published` | Published |
| `history.twg.pending` | Publishing |
| `history.twg.notPublished` | Not published: {reason} |
| `history.twg.reason.permissions` | this project's permissions can't be mirrored safely |
| `history.twg.error` | Couldn't load the Teamwork Graph status. |
| `history.twg.retry` | Retry publishing |
| `history.twg.reason.anyone` | the project is open to anyone, so it can't be limited to people who can browse it |
| `history.twg.reason.issueSecurity` | the project uses issue security, so some cases are hidden from some people |
| `history.twg.reason.roleOnIssue` | some people can only see work items they reported or are assigned |
| `history.twg.reason.tooManyUsers` | more than {count, number} people can browse the project |
| `history.twg.notPublishedShort` | Not published |
| `history.twg.retired` | Not published: the procedure is retired |
| `history.twg.failed` | Couldn't publish |
| `history.twg.retryError` | Couldn't start publishing. Try again. |
| `history.twg.howTo` | Not connected: how to connect |
| `history.twg.howTo.step1` | A site admin opens Atlassian Administration, then Apps, Sites, this site, Connected apps, and Trodden. |
| `history.twg.howTo.step2` | On the Connections tab, under Teamwork Graph connectors, they select Connect for Trodden procedures. |
| `history.twg.howTo.step3` | Trodden then publishes the current version. Rovo agents, MCP clients and skill.md work without it. |
| `history.diff.title` | Changes from v{from} |
| `history.diff.compare` | Compare |
| `history.diff.with` | with v{to} |
| `history.diff.none` | No changes to steps or conditions. |
| `history.onlyV1` | Only one version so far. Changes appear here when there's a v2. |
| `history.reads.title` | Agent reads (last 90 days) |
| `history.reads.col.surface` | Read by |
| `history.reads.col.version` | Version |
| `history.reads.col.time` | Time |
| `history.reads.col.item` | Work item |
| `history.reads.col.reader` | On behalf of |
| `history.reads.surface.rovo` | Rovo agent |
| `history.reads.surface.mcp` | MCP client |
| `history.reads.surface.skill` | skill.md download |
| `history.reads.anyUser` | a user |
| `history.reads.noItem` | Not tied to a work item |
| `history.reads.empty` | No agent has read this procedure in the last 90 days. |
| `history.reads.retention` | Agent reads are kept for 90 days. |
| `history.reads.error` | Couldn't load agent reads. |
| `history.empty.title` | No approved versions yet |
| `history.empty.body` | Versions appear here once the draft is approved. |
| `history.empty.action` | Review draft |
| `history.error.title` | Couldn't load version history |
| `history.error.body` | Jira didn't respond in time. Approved versions are never lost. Try again. |

Shared: `version.*`, `diff.*`, `status.connected`, `status.notConnected`, `common.*`.

## Accessibility

- `h1` "History"; `h2` per section in the detail.
- The versions list is a `listbox`; the current version's name includes "current".
- Diff and reads are real tables with header cells; kind of change is text.
- `<time datetime>` for every timestamp, formatted with `Intl.DateTimeFormat` in the viewer's time
  zone.
- Contrast: meta text `color.text.subtlest` 5.1:1 light, 5.8:1 dark on surface; diff kinds per
  their families (added 6.1:1, removed 6.5:1, changed 6.7:1, renamed 7.8:1, light).
- Targets: 44 px rows and selects at 375.
