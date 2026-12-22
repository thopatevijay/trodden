# Admin page

Jira module: `jira:adminPage` (Custom UI). Site admins only; every seeding and removal call checks
the site admin as the user (ADR-0011, ADR-0021). Built across M1 (sample), M2 (owners, settings) and
M3 (health, Simulate new work, Teamwork Graph status).

## Purpose and the one job

Set Trodden up on a site and keep it healthy. **The one job:** get a working procedure to review
(load the sample or assign an owner), then keep an eye on runs, spend and connections.

## Users

- **Site admin** (primary): installs, loads or removes the sample, assigns owners, sets limits.
- **Hackathon judge:** step one of the judges' guide is "Load sample" here; at 3:10 the demo uses
  "Simulate new work".
- **Agent builder:** checks the Teamwork Graph connection and pending publications.

## Storyboard

- **Before 1:00** (judges' guide step one, off-camera): "Load sample" creates the fictional refund
  project with about 50 resolved cases.
- **3:10**: "Simulate new work" resolves new sample cases after v1 is approved, some skipping a step,
  which leads to the drift alert in `drift.md`.
- **3:40**: the bonus modules on screen: the Teamwork Graph connection status and pending
  publications in the health panel.

## Layout

### 1440 (`lg`)

```
Trodden settings
┌──────────────────────────────────────────────────┬─────────────────────────┐
│ Sample workspace                                  │ Health                  │
│ Refund over policy limit (TROD): 50 cases created.│ Recent runs             │
│ Fictional data.  [Sample data]                    │ [Draft] Refund... 50    │
│ [Simulate new work]  [Remove sample]              │ [Run failed] Bug  Jira  │
│                                                   │ limited reads           │
│ Procedures and owners                             │ Today's LLM use         │
│ Project     Work type       Owner        [Assign] │ 12,400 of 200,000 tokens│
│ TROD        Refund over...  Finance ops  [Change] │ about $0.06             │
│ [Create a procedure]                              │ Pending publications    │
│                                                   │ 2 versions waiting      │
│ Settings                                          │                         │
│ Pause LLM and agents           [ off ]            │ Teamwork Graph          │
│ Show people's names            [ off ]            │ [Connected]             │
│ Raise drift after [3] of the last [10] cases [Save]│ Published 2 Pending 1   │
│                                                   │ Failed 1   [Retry all]  │
└──────────────────────────────────────────────────┴─────────────────────────┘
```

- Page header `admin.title`. Main column max 760 px with sections `h2`: sample workspace, procedures
  and owners, settings. Right rail 360 px: health panel and Teamwork Graph status, on
  `elevation.surface.sunken`.
- Sample section: status line + primary actions. "Load sample" is the page's only primary button
  when no sample exists; once the sample is present, "Simulate new work" is the primary.
- Procedures and owners: `@atlaskit/dynamic-table` (project, work type, owner, action). The owner
  assignment dialog (`@atlaskit/modal-dialog`): project select, work-type select (only types without
  a procedure when creating), owner `@atlaskit/user-picker`, optional owner team (`admin.owner.team`,
  plain text, shown instead of the person's name by default).
- Settings: `@atlaskit/toggle` for the kill switch and show names, each with a help line;
  `@atlaskit/textfield` (`type="number"`) pair for drift k and N inside an `@atlaskit/form`.

### 768 (`sm`)

One column; the health panel and Teamwork Graph move below settings. The owner table becomes a list
(work type and project on line one, owner on line two, action at the right).

### 375 (`xxs`)

One column; each section is collapsible (`aria-expanded` headings), sample section open by default.
All buttons full width at 44 px. The drift threshold fields sit on separate lines with their labels.

## Components

Run-progress bar (seeding and removing), status pattern (not connected, connected, kill switch on,
run failed, sample data), confirm dialog (remove, delete previous sample, kill switch on), empty-state
block, error block with a next action, `@atlaskit/dynamic-table`, `@atlaskit/user-picker`,
`@atlaskit/toggle`, `@atlaskit/textfield`, `@atlaskit/form`, `@atlaskit/flag`.

## States

| State | When | What shows |
|---|---|---|
| **Loading** | first fetch | Header renders; each section shows 2 skeleton lines. Past 2 s: `common.loading.slow`. |
| **Setting up…** | migrations not finished | `common.settingUp` with `common.settingUp.body`; sections hidden until ready. |
| **Empty: no sample** | no sample on this site | Sample section: `admin.sample.empty.title`, `admin.sample.empty.body`, primary `admin.sample.load`. |
| **Seeding** (resumable, progress) | load in progress | Run-progress bar with determinate count `admin.sample.seeding` ("Creating sample cases: 32 of 50"); `admin.sample.seedingNote` (safe to leave). Polls every 2 s. Other actions disabled. |
| **Seed failed → resume** | seeding stopped | Error block `admin.sample.failed.title`, reason line (`admin.sample.failed.reason`), primary `admin.sample.resume` (continues from the last created case), secondary `admin.sample.remove`. From v1.0.4 the reason names the cause when the server knows it: a missing project permission of the app, with the fix (`reasonMissingPermission`); no transition into a step's status (`reasonNoTransition`); a workflow that isn't on the sample's statuses (`reasonWorkflowMismatch`); a refused status change or Team edit, or another Jira error, with its HTTP status (`reasonTransitionRefused`, `reasonEditRefused`, `reasonOtherStatus`). The same reasons apply to a failed simulate batch. |
| **Sample from a previous install** | tagged sample objects found on install | Warning section message `admin.sample.previous.title`, `admin.sample.previous.body` with the project key; actions `admin.sample.adopt` and `admin.sample.deletePrevious` (confirm dialog `admin.sample.deleteConfirm.*`, danger). |
| **Sample ready** | seeded | `admin.sample.ready` with the project key and `common.sampleData` badge; actions `admin.sample.simulate`, `admin.sample.open`, `admin.sample.remove`. |
| **Simulate new work** | sample ready | Before v1 is approved, the button is disabled with the visible reason `admin.sample.simulateNeedsApproval`. Under it, `admin.sample.simulateHelp`. When pressed: focus moves to the progress block, `admin.sample.simulating` with progress, and `admin.sample.live.simulateStarted` is announced; on finish an inline success message `admin.sample.simulated` (stays visible; `admin.sample.live.simulateFinished` is announced), with link `admin.sample.simulatedLink` once the drift screen exists (M3-04). A failed or stalled batch shows `admin.sample.simulateFailed.*` and `admin.sample.simulateResume`. |
| **Removing** | remove in progress | Run-progress bar `admin.sample.removing` with counts; actions disabled. |
| **Empty: no procedures** | no procedures on the site | Owners section: `admin.owners.empty` with the action `home.empty.create`. |
| **Not connected** (Teamwork Graph) | no connection created by an admin | Status `status.notConnected`; `admin.twg.notConnected.body`; `admin.twg.howTo` expands numbered steps `admin.twg.step1`..`step3` (a real sequence). States that Rovo, MCP and `skill.md` work without it. Steps 1 and 2 follow the M0-06 spike and M3-06's history help; step 3 names the block's Retry all (M4-08). |
| **Connected** | connection present | `status.connected`, `admin.twg.connected.body`. |
| **Teamwork Graph counts and Retry all** (M4-08) | the block has loaded | Under `admin.twg.counts`: published (`admin.twg.published`), pending (`admin.twg.pending`: waiting to publish, or waiting for the connection) and failed (`admin.twg.failed`: an error, or a project whose permissions can't be mirrored) over each procedure's current version. `admin.twg.retryAll` sits beside them only when connected and pending + failed > 0. Pressed: the button reads `admin.twg.queued` (disabled) and `admin.twg.queuedBody` is announced until the counts change; a failure shows `admin.twg.retryError` (or `admin.twg.retryNotConnected`) as an alert and offers the button again. Loading is a skeleton at the loaded height; a failed load is `admin.twg.error` with `common.retry` (the Partial state). |
| **Kill switch on** | toggle on | Toggle on; status `status.killSwitchOn` next to it; `admin.kill.onBody`. Turning it on asks first (`admin.kill.confirm.*`). The global banner (`common.killSwitch.banner`) shows on every Trodden screen. |
| **Partial** | health panel or Teamwork Graph status fails while settings load | The failed panel shows an error block `admin.health.error` with `common.retry`; the rest works. |
| **Error** | the page fails to load | Error block `admin.error.title`, `admin.error.body`, `common.retry`. |
| **Not a site admin** | Jira shows the page only to admins; if a call is rejected | `common.notFound.title`, `common.notFound.body`. |
| **Health: empty** | no runs yet | `admin.health.runs.empty`. |
| **Success** | all loaded | As in the layouts. Settings saves confirm with a flag `admin.settings.saved`. |

Health shows run states, case counts, failure reasons and Trodden's own step processing times
(`admin.health.runs.collectMs` / `mineMs` / `labelMs`, measured by the app, real on sample data too;
ticket M1-04). It never shows case or status durations (sample timestamps are seed-time). Failures
cover the last 24 hours (`admin.health.failures.title`, ticket M1-04); the full M1-04 copy is in
`static/ui/src/i18n/en.json` under `admin.health.*`. Owners appear as the owner team if set, otherwise `home.owner.assigned`; names only with
"Show names" on. The user picker shows names because it assigns a person; that is the one exception.

## Interactions and keyboard

- Tab order: sample actions → owners table (action per row) → create button → settings toggles →
  drift fields → save → health (runs list, retry) → Teamwork Graph (how-to toggle).
- Drift threshold validation (inline, on blur and submit): whole numbers; N from 3 to 50; k from 1 to
  N (`admin.drift.error.range`, `admin.drift.error.kOverN`).
- Toggles save immediately and confirm with a flag; the kill switch asks first when turning on, not
  when turning off.
- Remove sample and delete previous sample use danger confirm dialogs that name the project key.

## Copy

| Key | English |
|---|---|
| `admin.title` | Trodden settings |
| `admin.sample.title` | Sample workspace |
| `admin.sample.empty.title` | Try Trodden on sample data |
| `admin.sample.empty.body` | Creates a project with about 50 resolved refund cases from a fictional process, with teams instead of people. It uses real Jira data on this site, and you can remove it later. |
| `admin.sample.load` | Load sample |
| `admin.sample.seeding` | Creating sample cases: {done, number} of {total, number} |
| `admin.sample.seedingNote` | You can leave this page. Creating continues. |
| `admin.sample.failed.title` | Creating the sample stopped |
| `admin.sample.failed.reason` | Stopped at {done, number} of {total, number}: {reason} |
| `admin.sample.failed.reasonJira` | Jira limited how fast Trodden could create work items. |
| `admin.sample.failed.reasonPermission` | Jira rejected a request. Check that you are a site admin. |
| `admin.sample.resume` | Resume |
| `admin.sample.failed.reasonStalled` | Trodden stopped hearing from the job that creates the sample. |
| `admin.sample.failed.reasonStalledRemove` | Trodden stopped hearing from the job that removes the sample. |
| `admin.sample.failed.reasonOther` | Jira returned an error Trodden didn't expect. |
| `admin.sample.failed.reasonMissingPermission` | Trodden's app is missing {count, plural, one {this Jira permission} other {these Jira permissions}} in project {key}: {permissions}. In {key}'s permission scheme, grant {count, plural, one {it} other {them}} to the atlassian-addons-project-access role, then select Resume. |
| `admin.sample.permission.browse` / `.create` / `.edit` / `.transition` / `.comment` | Browse projects / Create work items / Edit work items / Transition work items / Add comments (Jira's permission names; joined as a list) |
| `admin.sample.failed.reasonNoTransition` | Jira offered no transition into the next status of {key}'s sample workflow. |
| `admin.sample.failed.reasonWorkflowMismatch` | {key}'s workflow doesn't match the sample's statuses, so Jira offers no step into the next one. Select Remove sample, then Load sample. |
| `admin.sample.failed.reasonTransitionRefused` | Jira refused a status change ({status}). |
| `admin.sample.failed.reasonEditRefused` | Jira refused to set the Team field ({status}). The field may not be on {key}'s edit screen. |
| `admin.sample.failed.reasonOtherStatus` | Jira returned an error Trodden didn't expect ({status}). |
| `admin.sample.failed.reasonForeign` | Project {key} has work items Trodden didn't create, so it was not deleted. Move or delete those items in Jira, then try again. |
| `admin.sample.previous.title` | Sample found from a previous install |
| `admin.sample.previous.body` | Project {key} was created by an earlier install of Trodden. Use it again, or delete it. |
| `admin.sample.adopt` | Use this sample |
| `admin.sample.deletePrevious` | Delete it |
| `admin.sample.deleteConfirm.title` | Delete project {key}? |
| `admin.sample.deleteConfirm.body` | This deletes the sample project and its work items from Jira. Procedures for it are removed too. |
| `admin.sample.deleteConfirm.action` | Delete {key} |
| `admin.sample.ready` | {workType} ({key}): {count, plural, one {# case} other {# cases}} created. Fictional data. |
| `admin.sample.open` | Open sample project |
| `admin.sample.simulate` | Simulate new work |
| `admin.sample.simulateHelp` | Resolves {count, plural, one {# new sample case} other {# new sample cases}}, some skipping a step, and checks them against the approved version. |
| `admin.sample.simulateNeedsApproval` | Approve v1 of the sample procedure first. New work is only checked against an approved version. |
| `admin.sample.simulating` | Resolving new sample cases: {done, number} of {total, number} |
| `admin.sample.simulated` | {count, plural, one {# sample case} other {# sample cases}} resolved and queued for checking. |
| `admin.sample.simulatedLink` | View drift |
| `admin.sample.remove` | Remove sample |
| `admin.sample.removeConfirm.title` | Remove the sample? |
| `admin.sample.removeConfirm.body` | This deletes project {key}, its fields' sample values and its procedure. Other projects are not touched. |
| `admin.sample.removeConfirm.action` | Remove sample |
| `admin.sample.removing` | Removing sample: {done, number} of {total, number} Jira objects deleted |
| `admin.owners.title` | Procedures and owners |
| `admin.owners.col.project` | Project |
| `admin.owners.col.workType` | Work type |
| `admin.owners.col.owner` | Owner |
| `admin.owners.assign` | Assign owner |
| `admin.owners.change` | Change owner |
| `admin.owners.empty` | No procedures yet. Create one for a work type and assign its owner. |
| `admin.owner.dialogTitle` | Assign an owner |
| `admin.owner.project` | Project |
| `admin.owner.workType` | Work type |
| `admin.owner.person` | Owner |
| `admin.owner.personHelp` | The owner finds, reviews and approves this procedure. |
| `admin.owner.team` | Owner team (optional) |
| `admin.owner.teamHelp` | Shown instead of the owner's name, for example "Finance operations". |
| `admin.owner.save` | Save owner |
| `admin.owner.saved` | Owner saved |
| `admin.settings.title` | Settings |
| `admin.kill.label` | Pause LLM and agents |
| `admin.kill.help` | Stops wording suggestions and agent responses on this site. Procedures stay readable in Jira. |
| `admin.kill.onBody` | Agents are told procedures are paused. Discovery still runs with Jira names. |
| `admin.kill.confirm.title` | Pause LLM and agents? |
| `admin.kill.confirm.body` | Rovo agents and MCP clients stop getting procedures until you turn this off. |
| `admin.kill.confirm.action` | Pause |
| `admin.names.label` | Show people's names |
| `admin.names.help` | Off by default. When off, Trodden shows roles and teams, such as "the procedure owner". |
| `admin.drift.label` | Drift alerts |
| `admin.drift.field` | Raise drift after {k} of the last {n} cases |
| `admin.drift.k` | Cases that changed |
| `admin.drift.n` | Recent cases |
| `admin.drift.help` | Default: 3 of the last 10. |
| `admin.drift.error.range` | Recent cases must be a whole number from 3 to 50. |
| `admin.drift.error.kOverN` | Cases that changed must be from 1 to {n, number}. |
| `admin.settings.save` | Save |
| `admin.settings.saved` | Settings saved |
| `admin.health.title` | Health |
| `admin.health.runs` | Recent runs |
| `admin.health.runs.item` | {workType}: {count, plural, one {# case} other {# cases}} |
| `admin.health.runs.empty` | No runs yet. |
| `admin.health.failures.title` | Failures in the last 24 hours |
| `admin.health.spend` | Today's LLM use |
| `admin.health.spendValue` | {used, number} of {cap, number} tokens |
| `admin.health.spendCost` | about {cost, number, ::currency/USD} |
| `admin.health.spendCapped` | Today's limit is reached. Wording falls back to Jira names until tomorrow. |
| `admin.health.pending` | Pending publications |
| `admin.health.pendingValue` | {count, plural, =0 {None} one {# version waiting for Teamwork Graph} other {# versions waiting for Teamwork Graph}} |
| `admin.health.pendingHint` | Versions publish once Teamwork Graph is connected, or on the next retry if it already is. Rovo agents, MCP clients and skill.md don't wait for it. |
| `admin.health.retry` | Retry |
| `admin.health.error` | Couldn't load health. |
| `admin.twg.title` | Teamwork Graph |
| `admin.twg.notConnected.body` | Approved procedures aren't published to Teamwork Graph yet. Rovo agents, MCP clients and skill.md work without it. |
| `admin.twg.connected.body` | Approved procedures are published, visible only to people who can browse the project. |
| `admin.twg.howTo` | How to connect |
| `admin.twg.step1` | In Atlassian Administration, open Apps, Sites, this site, Connected apps, and Trodden. |
| `admin.twg.step2` | On the Connections tab, under Teamwork Graph connectors, select Connect for Trodden procedures. |
| `admin.twg.step3` | Come back here. Trodden publishes the current versions within the hour; to publish now, press Retry all beside the counts. |
| `admin.twg.counts` | Current versions |
| `admin.twg.published` | Published |
| `admin.twg.pending` | Pending |
| `admin.twg.failed` | Failed |
| `admin.twg.retryAll` | Retry all |
| `admin.twg.queued` | Queued |
| `admin.twg.queuedBody` | {count, plural, one {# version is} other {# versions are}} queued for publishing. The counts update as each one finishes. |
| `admin.twg.retryError` | Couldn't start publishing. Try again. |
| `admin.twg.retryNotConnected` | Teamwork Graph isn't connected, so nothing was queued. Connect it first. |
| `admin.twg.error` | Couldn't load the Teamwork Graph status. |
| `admin.twg.errorBody` | The rest of this page still works. Try again. |
| `admin.error.title` | Couldn't load settings |
| `admin.error.body` | Jira didn't respond in time. Try again. |

Shared: `status.*`, `common.*`, `run.stage.*`, `home.empty.create`, `home.owner.assigned`.

## Accessibility

- `h1` `admin.title`; `h2` per section; the how-to steps are an ordered list.
- Toggles have visible labels and help text via `aria-describedby`; their state is announced.
- Progress (seeding, simulating, removing) announces start, every 10 cases, and finish, politely.
- Number fields have visible labels (`admin.drift.k`, `admin.drift.n`) and inline errors linked with
  `aria-describedby`; errors are text plus the error icon, not red borders alone.
- Contrast: rail on `surface.sunken`: text 13.5:1, subtle 7.4:1, subtlest 4.8:1 (light).
- Targets: 44 px at 375 for every button, toggle row and field.
