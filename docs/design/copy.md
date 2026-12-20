# Copy catalogue

Every user-visible string in the design specs, as `key → English`. M1-03 and M3-09 move these into
`static/ui/src/i18n/en.json` (this ticket does not touch that file). The building ticket may adjust
wording only through a spec change, so the specs and the catalogue stay in step.

## Rules

- **Key scheme:** `<screen>.<area>.<element>` (`home.empty.title`, `draft.run.failedTitle`). Shared
  strings: `common.*` (app-wide), `status.*` (status labels, `tokens.md` §4), `evidence.*`, `path.*`,
  `exceptions.*`, `outliers.*`, `labelSource.*`, `version.*`, `diff.*`, `run.*`, `accept.*`,
  `error.*` (components). Screens: `home.*`, `draft.*`, `sop.*`, `approve.*`, `drift.*`,
  `history.*`, `issuePanel.*`, `admin.*`.
- **ICU MessageFormat.** Every count uses a plural form, for example
  `{count, plural, one {# case} other {# cases}}`; numbers use `{n, number}`; dates and times use
  `{date, date, medium}` and `{date, time, short}`, formatted in the viewer's time zone (ADR-0018).
- **Jira text is a parameter, never markup.** `{workType}`, `{status}`, `{step}`, `{team}`,
  `{field}`, `{sentence}`, `{item}` and `{key}` come from Jira or the user and are inserted as plain
  text (ADR-0012). `{operator}` is one of `>`, `≥`, `<`, `≤`, `=`, rendered from the fixed grammar
  (ADR-0022).
- **Roles, not names.** `{role}` and `{approver}` resolve to `common.roleOwner` ("the procedure
  owner") or `common.roleAdmin` ("a project admin"), or to `common.you`. A person's name is passed
  only when "Show names" is on (ADR-0026).
- **What is not here:** example data in the wireframes (work-type names such as "Refund over policy
  limit", status names, team names, case keys, amounts) is Jira data shown at read time, not
  catalogue text.
- **Never in any string:** percentages of cases or of compliance; case or status durations (Trodden's own step processing times on the admin health panel are the one exception, M1-04); credit to the AI or the
  LLM for finding anything (the LLM "suggests wording" or "suggests a match"); person names by
  default.

The tables below are grouped by key prefix and list the spec that defines each group. Every key
referenced in a spec appears here.

## `status.*`

Defined in: `tokens.md`

| Key | English |
|---|---|
| `status.approved` | Approved v{version} |
| `status.draft` | Draft |
| `status.driftOpen` | Drift: {count, plural, one {# open alert} other {# open alerts}} |
| `status.workflowChanged` | Workflow changed since v{version} |
| `status.notEnoughSignal` | Not enough signal |
| `status.notConnected` | Not connected |
| `status.running` | Finding the procedure |
| `status.runFailed` | Run failed |
| `status.noApproved` | No approved procedure |
| `status.alertResolved` | Resolved |
| `status.exception` | Exception |
| `status.connected` | Connected |
| `status.killSwitchOn` | Paused by admin |

## `labelSource.*`

Defined in: `components.md`, `tokens.md`

| Key | English |
|---|---|
| `labelSource.llm` | Suggested by LLM |
| `labelSource.deterministic` | Jira name |
| `labelSource.deterministic.tip` | This is the status or field name from Jira. No wording was suggested. |
| `labelSource.llm.tip` | The LLM suggested this wording. The step, its order and its count come from the event log. |
| `labelSource.owner` | Edited by owner |
| `labelSource.owner.tip` | The procedure owner wrote this wording. |
| `labelSource.comments` | Suggested by LLM from comments |
| `labelSource.comments.tip` | Suggested from comments on these cases. Comments can be wrong, so it is not included unless you accept it. |
| `labelSource.sop` | From your SOP |
| `labelSource.sop.tip` | Matched to a sentence in the SOP you pasted. Confirm each match. |

## `common.*`

Defined in: `README.md`, `components.md`, `tokens.md`

| Key | English |
|---|---|
| `common.sampleData` | Sample data |
| `common.product` | Trodden |
| `common.retry` | Try again |
| `common.reload` | Reload |
| `common.cancel` | Cancel |
| `common.close` | Close |
| `common.dismiss` | Dismiss |
| `common.showMore` | Show more |
| `common.showLess` | Show less |
| `common.learnMore` | How this works |
| `common.notFound.title` | Not found |
| `common.notFound.body` | This page doesn't exist, or you don't have access to the project. |
| `common.loading.slow` | Still loading. Jira is responding slowly. |
| `common.sampleData.note` | Fictional refund cases created on this site. Durations are hidden because sample timestamps are from setup time. |
| `common.killSwitch.banner` | An admin has paused Trodden's LLM use and agent responses. Procedures stay readable here. |
| `common.settingUp` | Setting up… |
| `common.settingUp.body` | Trodden is preparing its storage on this site. This usually takes a few seconds. |
| `common.roleOwner` | the procedure owner |
| `common.roleAdmin` | a project admin |
| `common.you` | you |
| `common.ownerTeam` | {role} ({team}) |
| `common.at` | {date} at {time} (date medium, time short, formatted by the caller in the viewer's time zone) |
| `common.newTab` | (opens in a new tab) |

## `evidence.*`

Defined in: `components.md`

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

## `path.*`

Defined in: `components.md`

| Key | English |
|---|---|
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
| `path.actionsAriaBranch` | Actions for branch step: {label} |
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

## `exceptions.*`

Defined in: `components.md`

| Key | English |
|---|---|
| `exceptions.title` | Exceptions |
| `exceptions.rework` | Sent back to {status} and redone |
| `exceptions.empty` | No exceptions in these cases. |
| `exceptions.commentsOff` | Suggestions from comments are off. |

## `outliers.*`

Defined in: `components.md`

| Key | English |
|---|---|
| `outliers.title` | Outliers |
| `outliers.body` | Seen in too few cases to be a step. Not included. Check them in case they matter. |
| `outliers.item` | {from} then {to} |
| `outliers.toggleShow` | Show {count, plural, one {# outlier} other {# outliers}} |
| `outliers.toggleHide` | Hide outliers |
| `outliers.empty` | No outliers. Every case followed a counted path. |

## `version.*`

Defined in: `components.md`

| Key | English |
|---|---|
| `version.current` | v{version}, current |
| `version.superseded` | v{version} |
| `version.draftOf` | Draft v{version} |
| `version.aria` | Version {version} |

## `diff.*`

Defined in: `components.md`

| Key | English |
|---|---|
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

## `run.*`

Defined in: `components.md`

| Key | English |
|---|---|
| `run.stage.queued` | Waiting to start |
| `run.stage.collecting` | Reading resolved work: {done, number} of {total, number} |
| `run.stage.mining` | Finding the steps and branches |
| `run.stage.labelling` | Suggesting wording |
| `run.stage.labellingSkipped` | Wording skipped. Showing Jira names. |
| `run.stage.done` | Done |
| `run.trackerAria` | Progress of finding the procedure |

## `error.*`

Defined in: `components.md`

| Key | English |
|---|---|
| `error.runId` | Run ID: {runId} |

## `accept.*`

Defined in: `components.md`

| Key | English |
|---|---|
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

## `home.*`

Defined in: `screens/home.md`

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
| `home.partial.drift` | Drift unknown |
| `home.live.drafted` | Draft ready for {workType} |

## `draft.*`

Defined in: `screens/draft-review.md`

| Key | English |
|---|---|
| `draft.breadcrumb.home` | Procedures |
| `draft.back` | Procedures |
| `draft.meta.found` | Found from {count, plural, one {# resolved case} other {# resolved cases}} |
| `draft.meta.honesty` | Steps, branches and counts come from the event log. The LLM only suggests wording, and you confirm it. |
| `draft.meta.honestyComments` | Steps from Jira statuses, branches and counts come from the event log. The LLM suggests wording, and steps from comments that you accept. |
| `draft.tab.procedure` | Procedure |
| `draft.tab.sop` | Compare with SOP |
| `draft.tab.sopCount` | Compare with SOP ({count, number}) |
| `draft.approve` | Approve v{version} |
| `draft.skip.path` | Skip to steps |
| `draft.skip.sop` | Skip to SOP comparison |
| `draft.skip.approve` | Skip to approve |
| `draft.run.note` | You can leave this page. The draft will be here when it's ready. |
| `draft.run.doneLive` | Draft ready: {count, plural, one {# step} other {# steps}} |
| `draft.run.failedTitle` | Couldn't find the procedure |
| `draft.run.reason.jira` | Jira limited how fast Trodden could read work items, and retries ran out. Try again in a few minutes. |
| `draft.run.reason.signal` | Not enough history: Trodden needs at least 30 resolved items with at least 3 distinct statuses. |
| `draft.run.reason.timeout` | Reading the history took too long. Try again; the run continues from where it stopped. |
| `draft.run.reason.unknown` | Something went wrong while reading the history. Try again. If it fails again, share the run number with your admin. |
| `draft.run.retry` | Try again |
| `draft.run.previous` | Showing the previous version |
| `draft.llm.title` | Showing Jira names |
| `draft.llm.reason.unavailable` | Wording suggestions are unavailable right now. |
| `draft.llm.reason.cap` | Today's limit for wording suggestions on this site is reached. It resets tomorrow. |
| `draft.llm.reason.paused` | An admin has paused wording suggestions. |
| `draft.llm.counts` | Steps, branches and counts are not affected. You can edit any wording yourself. |
| `draft.empty.title` | No draft yet |
| `draft.empty.body` | Find the procedure to see the steps your team takes, with the cases behind each one. |
| `draft.empty.bodyReadOnly` | The procedure owner or a project admin can find the procedure. |
| `draft.signal.title` | Not enough signal |
| `draft.error.title` | Couldn't load the draft |
| `draft.error.body` | Jira didn't respond in time. Nothing was lost. |
| `draft.readOnly` | Only the procedure owner or a project admin can edit or approve. |
| `draft.approved.meta` | Approved by {approver} from {count, plural, one {# case} other {# cases}} |
| `draft.approved.findAgain` | Find the procedure again |

## `sop.*`

Defined in: `screens/draft-review.md`

| Key | English |
|---|---|
| `sop.title` | Compare with your SOP |
| `sop.empty.title` | See where your SOP and practice disagree |
| `sop.empty.body` | Paste the written procedure. Trodden matches each sentence to a step or condition, and counts the cases. |
| `sop.paste.label` | SOP text |
| `sop.paste.limit` | Up to {max, number} characters. Plain text only. |
| `sop.paste.remaining` | {count, plural, one {# character} other {# characters}} left |
| `sop.paste.collapsed` | SOP pasted ({count, plural, one {# sentence} other {# sentences}}) |
| `sop.paste.replace` | Replace SOP |
| `sop.compare` | Compare |
| `sop.comparing` | Matching sentences to steps |
| `sop.gap.practised.title` | Practised, not written |
| `sop.gap.practised.body` | Your team does this, but the SOP doesn't mention it. |
| `sop.gap.practised.count` | {count, plural, one {# step} other {# steps}} |
| `sop.gap.written.title` | Written, never practised |
| `sop.gap.written.body` | The SOP says this, but no matching case did it. |
| `sop.gap.written.count` | {count, plural, one {# sentence} other {# sentences}} |
| `sop.gap.unmatched.title` | Couldn't match |
| `sop.gap.unmatched.body` | These sentences didn't match any step or condition, so they aren't counted. |
| `sop.gap.unmatched.count` | {count, plural, one {# sentence} other {# sentences}} |
| `sop.gap.none` | None |
| `sop.gap.countProvisional` | {count, number} for now (while suggested matches are undecided; BL-01 7883510337) |
| `sop.gap.pending` | {count, plural, one {# suggested match is} other {# suggested matches are}} waiting for you. Until you confirm or change each one, these counts are provisional and can change. |
| `sop.match.label` | Matched to: {step} |
| `sop.match.condition` | Matched to: when {field} {operator} {value} |
| `sop.match.confirm` | Confirm match |
| `sop.match.reject` | Not a match |
| `sop.match.confirmAria` | Confirm match: {sentence} |
| `sop.match.rejectAria` | Not a match: {sentence} |
| `sop.written.add` | Add to procedure |
| `sop.written.leave` | Leave out |
| `sop.written.addedNote` | Added from your SOP. No case did this yet. |
| `sop.replace.confirmTitle` | Replace the SOP? |
| `sop.replace.confirmBody` | Your confirmed matches for the current SOP will be cleared and the new text compared from scratch. |
| `sop.replace.confirmAction` | Replace SOP |
| `sop.error.llmTitle` | Couldn't compare right now |
| `sop.error.llmBody` | Matching sentences needs wording suggestions, which are unavailable right now. Your SOP text is saved. |

## `approve.*`

Defined in: `screens/approve.md`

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

## `drift.*`

Defined in: `screens/drift.md`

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
| `drift.confirm.revise.body` | Trodden finds the procedure again from resolved work, including the cases since v{version}. Review the draft and approve v{next}. Agents keep getting v{version} until you do. |
| `drift.confirm.exception.title` | Mark as exception? |
| `drift.confirm.exception.body` | v{version} stays the approved procedure. These {count, plural, one {# case} other {# cases}} won't count toward this alert again. |
| `drift.exception.noteLabel` | Note (optional) |
| `drift.exception.noteHelp` | Why these cases were exceptions. Up to 280 characters. |
| `drift.flag.reconfirmed` | v{version} reconfirmed |
| `drift.flag.exception` | Marked as exception |
| `drift.flag.reviseDraft` | Draft v{next} created |
| `drift.resolved.reconfirmed` | Reconfirmed by {role} on {date} |
| `drift.resolved.revised` | Revise to v{next} started by {role} on {date} |
| `drift.resolved.exception` | Marked as exception by {role} on {date} |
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
| `drift.empty.titleDecided` | No open alerts |
| `drift.empty.bodyDecided` | {followed, number} of {checked, plural, one {# case} other {# cases}} checked since v{version} was approved followed it. The rest are covered by the decisions below. |
| `drift.title.wrongBranch` | {step} done when it didn't apply |
| `drift.summary.wrongBranch` | {k, number} of the last {n, plural, one {# case} other {# cases}} resolved after v{version} was approved did {step}, although its condition didn't hold. |
| `drift.rate` | {conforming, number} of {checked, plural, one {# case} other {# cases}} followed v{version} since it was approved. |
| `drift.cases.hidden` | {count, plural, one {# case isn't} other {# cases aren't}} shown: deleted, or in a project you can't browse. They still count. |
| `drift.decide.badNote` | The note must be plain text, up to 280 characters. |
| `drift.section` | Drift |
| `issuePanel.driftOpen` | Drift open on v{version} |

## `history.*`

Defined in: `screens/history.md`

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
| `history.twg.reason.permissions` | Teamwork Graph can't match this project's permissions exactly |
| `history.twg.error` | Couldn't load the Teamwork Graph status. |
| `history.twg.retry` | Retry publishing |
| `history.twg.recheck` | Check permissions and retry |
| `history.twg.reason.anyone` | the project is open to anyone, so it can't be limited to people who can browse it |
| `history.twg.reason.issueSecurity` | the project uses issue security, so some cases are hidden from some people |
| `history.twg.reason.roleOnIssue` | some people can only see work items they reported or are assigned |
| `history.twg.reason.tooManyUsers` | more than {count, number} people can browse the project |
| `history.twg.notPublishedShort` | Not published |
| `history.twg.retired` | Not published: the procedure is retired |
| `history.twg.failed` | Couldn't publish |
| `history.twg.failedReason` | The last attempt didn't finish. Retry publishing to try again. |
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

## `issuePanel.*`

Defined in: `screens/issue-panel.md`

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
| `issuePanel.step.notApplies` | Doesn't apply ({field} is {value}) |
| `issuePanel.step.notAppliesEmpty` | Doesn't apply ({field} is empty) |
| `issuePanel.decides.or` | or |
| `issuePanel.decides.after` | After {step}: |
| `issuePanel.split.others` | {count, plural, one {# other went} other {# others went}} to {step} |
| `issuePanel.accepted.usually` | Usually also done (accepted from comments, {count, plural, one {# case} other {# cases}}): {label} |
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
| `issuePanel.loading` | Loading the procedure for this work item (screen-reader caption before `common.loading.slow`) |

## `admin.*`

Defined in: `screens/admin.md`

| Key | English |
|---|---|
| `admin.title` | Trodden settings |
| `admin.notFound.body` | This page is for site admins. A Jira admin can give you access. |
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
| `admin.sample.simulateHelp` | Resolves {count, plural, one {# new sample refund} other {# new sample refunds}}; {skips, number} of them skip the legal check. Each one is then checked against the approved version. |
| `admin.sample.simulateNeedsApproval` | Approve v1 of the sample procedure first. New work is only checked against an approved version. |
| `admin.sample.simulating` | Resolving new sample cases: {done, number} of {total, number} |
| `admin.sample.simulated` | {count, plural, one {# sample case} other {# sample cases}} resolved and queued for checking. |
| `admin.sample.simulatedLink` | View drift |
| `admin.sample.simulateProgressLabel` | Simulated work progress |
| `admin.sample.simulateResume` | Resume simulating |
| `admin.sample.simulateFailed.title` | Simulating new work stopped |
| `admin.sample.simulateFailed.body` | Stopped at {done, number} of {total, number}: {reason} |
| `admin.sample.simulateFailed.stalled` | Trodden stopped hearing from the job that resolves the new cases. |
| `admin.sample.error.noVersion` | Approve v1 of the sample procedure first. New work is only checked against an approved version. |
| `admin.sample.live.simulateStarted` | Simulating new work started. |
| `admin.sample.live.simulateFinished` | The new sample cases are resolved and queued for checking. |
| `admin.sample.error.notReady` | The sample isn't ready. Reload to see where it is. |
| `admin.sample.remove` | Remove sample |
| `admin.sample.removeConfirm.title` | Remove the sample? |
| `admin.sample.removeConfirm.body` | This deletes project {key}, its fields' sample values and its procedure. Other projects are not touched. |
| `admin.sample.removeConfirm.action` | Remove sample |
| `admin.sample.removing` | Removing sample: {done, number} of {total, number} |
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
| `admin.health.failures` | {count, plural, one {# failure} other {# failures}} in the last 7 days |
| `admin.health.spend` | Today's LLM use |
| `admin.health.spendValue` | {used, number} of {cap, number} tokens |
| `admin.health.spendCost` | about {cost, number, ::currency/USD} |
| `admin.health.spendCapped` | Today's limit is reached. Wording falls back to Jira names until 00:00 UTC. |
| `admin.health.spendDay` | Counted for {day} (UTC day) |
| `admin.kill.loadError` | Settings didn't load |
| `admin.kill.loadErrorBody` | Trodden couldn't read this site's settings. |
| `admin.kill.saveErrorOn` | Couldn't pause LLM and agents |
| `admin.kill.saveErrorOff` | Couldn't turn the pause off |
| `admin.kill.saveErrorBody` | The setting shown is still the saved one. Try again in a moment. |
| `admin.kill.saving` | Saving… |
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

## Walking skeleton (M1-03; replaced by the draft review screen in M2-07)

| Key | English |
|---|---|
| `run.stage.collectingStart` | Reading resolved work |
| `skeleton.steps.title` | Steps |
| `skeleton.edges.title` | Transitions |
| `skeleton.edges.row` | {from} then {to} |
| `skeleton.edges.cases` | {count, plural, one {# case} other {# cases}} |
| `skeleton.noAction` | A project admin can find the procedure. |
| `skeleton.empty.body` | Choose a work type below and find its procedure. Trodden reads its resolved work and shows each step with the cases behind it. |

In M1-03 the empty state for a project or Jira admin uses `skeleton.empty.body` with no `home.empty.create` action, because owner assignment arrives with `admin.md` (M2-08); each row offers `home.row.find` directly.

## Draft review additions (M2-07)

Keys the M2-07 build needed beyond the M0-09 catalogue. Same rules: ICU plurals, untrusted text is passed as a value, and every number is formatted in the viewer's locale.

| Key | English |
|---|---|
| `draft.meta.range` | Resolved between {from} and {to} |
| `draft.meta.labelLlm` | Wording by Claude Haiku |
| `draft.meta.labelJira` | Wording from status names |
| `draft.signal.guidance` | Try a work type with more resolved items, or ask an admin to load the sample workspace. |
| `draft.noPath.title` | No common path yet |
| `draft.noPath.body` | {variants, plural, one {# path} other {# different paths}} across {count, plural, one {# case} other {# cases}}, and none is followed by enough of them to be the procedure. |
| `run.stage.collected` | Read {count, plural, one {# resolved item} other {# resolved items}} |
| `path.rework` | Reopened in {count, plural, one {# case} other {# cases}} |
| `path.branch.summary` | {condition} → {step} · {n, number} of {total, number} |
| `path.branch.ownerDecidesCount` | {step} · {n, number} of {total, number} |
| `path.branch.counter` | {count, plural, one {# counter-example} other {# counter-examples}} |
| `cond.gt` | {field} > {value} |
| `cond.gte` | {field} ≥ {value} |
| `cond.lt` | {field} < {value} |
| `cond.lte` | {field} ≤ {value} |
| `cond.eq` | {field} = {value} |
| `cond.in` | {field} is one of {values} |
| `cond.and` | {a} and {b} |
| `evidence.notVisible` | {count, plural, one {# case is} other {# cases are}} not visible to you |
| `evidence.deleted` | {count, plural, one {# case was} other {# cases were}} deleted |
| `evidence.stillCounted` | Still counted from when the procedure was found. |
| `evidence.page` | Page {page, number} of {pages, number} |
| `evidence.prev` | Previous |
| `evidence.next` | Next |
| `evidence.loading` | Loading cases… |
| `evidence.error` | Couldn't load these cases. |
| `evidence.counterTitle` | Counter-examples |
| `evidence.matchedSkipped` | Matched the condition but skipped this step: {count, number} |
| `evidence.tookUnmatched` | Took this step without matching: {count, number} |
| `draft.meta.rangeOne` | Resolved on {date} |
| `path.branch.when` (changed) | When {condition}. The condition is built from `cond.*` with locale-formatted values, so one key covers numeric, currency and categorical rules. |
| `draft.meta.labelLlmSome` | Wording by Claude Haiku for {n, number} of {total, plural, one {# step} other {# steps}}. The rest show Jira names. |
| `path.branch.otherCases` | Other cases |

## Approval and versioning additions (M2-08)

| Key | English |
|---|---|
| `approve.success.body` | Agents now get v{version} for this work type. |
| `diff.reworded` | Reworded |
| `diff.rule` | Condition changed |
| `diff.support` | Count changed |
| `diff.team` | Team changed |
| `diff.reordered` | Moved |
| `diff.side` | {label} · {n, number} of {total, number} |
| `diff.ownerDecides` | Owner decides |
| `path.wordingAria` | Wording for {label} |
| `path.wordingSave` | Save wording |
| `path.wordingError` | Use one line of up to 80 characters. |
| `owner.label` | Owner: {owner} |
| `owner.none` | No owner yet |
| `owner.erased` | a removed account |
| `owner.searchLabel` | Search people |
| `owner.searchEmpty` | No people match. |
| `owner.searchError` | Couldn't search people. |
| `owner.searching` | Searching… |
| `owner.results` | {count, plural, one {# person found} other {# people found}}. Use the up and down arrow keys to move, then Enter to choose. |
| `owner.saveError` | Couldn't save the owner. Try again. |
| `history.open` | History |
| `history.back` | Back to the draft |
| `history.loading` | Loading versions |
| `history.current` | Current |
| `history.retired` | Retired. Agents get no approved procedure until a new version is approved. |
| `draft.approveBarAria` | Approve |
| `draft.edits` | {count, plural, one {# change} other {# changes}} since the draft |
| `history.detail.approved` (changed) | Approved by {role} on {date} at {time}. Date and time are formatted with Intl in the viewer's time zone. |
| `history.version.label` | v{version} |
| `path.actions` | Actions |
| `draft.approved.readOnly` | This draft is approved as v{version}. Approved versions can't be edited; find the procedure again to start a new version. |

## Agent surfaces additions (M2-11)

skill.md download on the procedure header and the "Use with MCP clients" panel (`screens/draft-review.md`,
"Agent surfaces"). `skill.md` and "MCP client" are named for what they are (README rule).

| Key | English |
|---|---|
| `skill.download` | Download skill.md |
| `skill.downloadAria` | Download skill.md for v{version} |
| `skill.preparing` | Preparing skill.md… |
| `skill.downloaded` | Downloaded {fileName}: the approved steps of v{version}, as data, for agents that load skill.md files. |
| `skill.showCopy` | No file? Copy skill.md instead |
| `skill.hideCopy` | Hide skill.md |
| `skill.copyLabel` | skill.md for v{version} |
| `skill.copy` | Copy skill.md |
| `skill.copied` | Copied skill.md. |
| `skill.copyFailed` | Couldn't copy. Select the text above and copy it. |
| `skill.error.title` | Couldn't prepare skill.md |
| `skill.error.body` | Jira didn't respond in time. The approved version is safe. Try again. |
| `skill.none` | There's no approved version to download. Approve the procedure first. |
| `skill.paused` | Trodden is paused by a site admin. skill.md downloads are off until it's turned back on. |
| `mcp.title` | Use with MCP clients |
| `mcp.body` | MCP clients such as Claude Desktop or Claude Code can read approved procedures through Trodden's MCP server, as the person who signs in. |
| `mcp.urlLabel` | Server URL |
| `mcp.copyUrl` | Copy URL |
| `mcp.copied` | Copied the server URL. |
| `mcp.copyFailed` | Couldn't copy. Select the URL and copy it. |
| `mcp.adminNote` | A site admin must turn on 'Expose tools' (Atlassian Administration → Apps → Sites → [site] → Connected apps → Trodden). |
| `mcp.clientNote` | Then add the URL in your MCP client and sign in with your Atlassian account. |
| `mcp.unavailable` | The server URL isn't available right now. Reload the page to try again. |

## Team field setting additions (ADR-0033)

Spec: `screens/home.md`, "Team field setting". `{name}` is a Jira field name (untrusted text, ADR-0012).

| Key | English |
|---|---|
| `teamField.title` | Team field |
| `teamField.loading` | Loading the team field… |
| `teamField.error` | Couldn't load the team field setting. |
| `teamField.current.none` | No team field is chosen, so steps show “Team not recorded”. |
| `teamField.current.sample` | Steps take their team from the sample's default Team field. |
| `teamField.current.setting` | Steps take their team from a field chosen for this project. |
| `teamField.help` | Each step shows the most common value of the team field in the cases that took it. Only single-select and radio-button fields can hold a team. |
| `teamField.nextRun` | A change applies to the next “Find the procedure” run. Drafts and approved versions keep the teams they have. |
| `teamField.readOnly` | Only a project admin or a procedure owner can change this. |
| `teamField.label` | Field that holds the team |
| `teamField.option.none` | No team field |
| `teamField.option.sampleDefault` | Sample default ({name}) |
| `teamField.option.unavailable` | Unavailable field ({id}) |
| `teamField.option.withId` | {name} ({id}) |
| `teamField.optionsLoading` | Loading fields… |
| `teamField.optionsError` | Couldn't load the fields. |
| `teamField.empty.title` | No field can hold a team yet |
| `teamField.empty.body` | Trodden reads the team from a single-select or radio-button field. A Jira admin can create one, then you can choose it here. |
| `teamField.save` | Save |
| `teamField.saving` | Saving… |
| `teamField.saved` | Saved. The next “Find the procedure” run uses this field. |
| `teamField.saveError` | Couldn't save. The setting is unchanged. |
| `teamField.refused` | That field can't hold a team. Choose a single-select or radio-button field. |
| `teamField.unavailableNote` | This field was deleted or can no longer hold a team. Choose another field, or steps show “Team not recorded”. |
| `teamField.savedNone` | Saved. The next “Find the procedure” run shows “Team not recorded”. |
| `teamField.current.unavailable` | The chosen field is unavailable, so steps show “Team not recorded”. |
