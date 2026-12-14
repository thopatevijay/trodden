# Draft review (hero screen)

Opened from home ("Find the procedure", "Review draft", "Open"). Same Custom UI resource as the
project page, routed in-app. Built minimally in M1-03, fully in M2-07 (draft) and M2-08 (SOP
comparison).

## Purpose and the one job

Let the owner check, step by step, that the draft is the procedure the team actually follows, and
see where the written SOP disagrees with practice. **The one job:** trust (or correct) each step by
opening its evidence, then approve.

## Users

- **Process owner** (primary): reviews, edits wording, accepts or dismisses suggestions, approves.
- **Hackathon judge:** clicks "9 of 9" and sees the nine cases; reads the gaps panel.
- **Project admin:** same as owner (may approve).
- **Team member, auditor:** read-only view of the draft or approved version.

## Storyboard

- **1:00**: the draft appears with its run progress; the judge clicks "9 of 9" to open the evidence;
  the owner pastes the SOP and sees two practised-but-unwritten steps and one
  written-but-never-practised step.
- **1:50**: the owner presses "Approve v1" in the approve bar (dialog in `approve.md`).

## Layout

### 1440 (`lg`)

```
Procedures / Refund over policy limit
Refund over policy limit   [Draft]  [Sample data]
Found from 50 resolved cases
Steps, branches and counts come from the event log. The LLM only suggests
wording, and you confirm it.
┌───────────────────────────────────────────────┬──────────────────────────┐
│ ┃ 1 Request logged          [Jira name]  9 of 9│ Compare with your SOP    │
│ ┃   Jira status: Open      Support team        │ [Paste SOP text ......]  │
│ ┃ 2 Check refund policy  [Suggested by LLM]    │ [Compare]                │
│ ┃   Jira status: Policy review  Support  9 of 9│                          │
│ ├─ Path splits                                 │ Practised, not written 2 │
│ │  When Amount > 500                   12 of 12│  Legal check     12 of 12│
│ │   ┃ 3 Legal check   Legal team               │  Finance approval 31/31  │
│ │  Otherwise                           38 of 38│ Written, never practised │
│ │   ┃ 3 Team lead OK  Support team             │  "Manager sign-off under │
│ ┃ 4 Finance approval  Finance team    50 of 50 │   100"            0 of 31 │
│ ┃ 5 Refund issued     Finance team    50 of 50 │  [Add to procedure][Leave│
│ Exceptions                                     │ Couldn't match 1         │
│  Sent back to Policy review and redone  4 of 50│  "Be polite to customers"│
│ Outliers  [Show 2 outliers]                    │                          │
├───────────────────────────────────────────────┴──────────────────────────┤
│ 2 suggestions not yet accepted or dismissed              [Approve v1]    │  sticky
└──────────────────────────────────────────────────────────────────────────┘
```

- Breadcrumb `@atlaskit/breadcrumbs`: `draft.breadcrumb.home` / `{workType}`.
- Header: work-type name as `h1`, status badge, sample badge. Under it `draft.meta.found` and
  `draft.meta.honesty` in `color.text.subtle`, max `trodden.measure`.
- Main column 760 px: the evidence path (step rows with the left SVG path, branch blocks), then
  exceptions, then outliers. Path weight per step = `trodden.path.stroke` scale on n / N.
- Right rail 360 px on `elevation.surface.sunken`: the SOP comparison (paste box, then three gap
  groups). Sticky within the viewport while the path scrolls.
- Approve bar: full-width, `elevation.surface.raised` + `elevation.shadow.raised`, sticky to the
  bottom of the iframe. Left: `accept.pendingCount` (only if > 0; `accept.pendingCountShort` at 375). Right: primary button
  `draft.approve` ("Approve v1", or "Approve v{n}" on a revision).

### 768 (`sm`)

- One column. `@atlaskit/tabs` under the header: `draft.tab.procedure` and `draft.tab.sop`
  (the SOP tab label carries the gap count `draft.tab.sopCount` once compared).
- The path keeps its left rail; step rows stack meta under the label.
- Approve bar stays sticky; same content.

### 375 (`xxs`)

```
< Procedures
Refund over policy limit
[Draft] [Sample data]
Found from 50 resolved cases...
[ Procedure | Compare with SOP (3) ]
┃ 1 Request logged
┃   [Jira name]  Support team
┃   [ 9 of 9 cases               ]   44 px
┃ 2 Check refund policy
...
┌──────────────────────────────────┐
│ 2 pending                        │
│ [ Approve v1                   ] │ 44 px, fixed
└──────────────────────────────────┘
```

- Padding `space.200`; path rail 16 px; evidence badge on its own line with `evidence.badgeLong`.
- The evidence popover opens as a bottom sheet. Row actions open as a `@atlaskit/dropdown-menu` with
  44 px items.
- Breadcrumb collapses to a back link `draft.back`.

## Components

Step row, evidence badge and popover, branch block, exception list, outlier list, label-source chip,
run-progress bar, per-item accept control, empty-state block, error block, version pill; plus
`@atlaskit/breadcrumbs`, `@atlaskit/tabs`, `@atlaskit/textarea`, `@atlaskit/section-message`,
`@atlaskit/button`.

## States

| State | When | What shows |
|---|---|---|
| **Loading** | opening an existing draft | Header renders from the home row data; path shows 5 skeleton step rows; SOP rail shows its static paste box. Past 2 s: `common.loading.slow`. |
| **Run in progress** | a run is queued or active (polled every 2 s) | Header status `status.running`. The run-progress bar (three stages, `run.stage.*`) replaces the path. Below it `draft.run.note` (you can leave; the draft will be here). The SOP paste box stays usable. When the run reaches `drafted`, the path draws once (`trodden.path.draw`) and focus is not moved; a polite announcement reads `draft.run.doneLive`. |
| **Run failed** | run state `failed` | Error block `draft.run.failedTitle` with the reason mapped from the run error: `draft.run.reason.jira`, `draft.run.reason.signal`, `draft.run.reason.timeout`, `draft.run.reason.unknown`; actions `draft.run.retry` (owner/admin) and `error.runId` as meta. The previous draft or approved version, if any, stays visible below, labelled `draft.run.previous`. |
| **LLM unavailable** | labelling skipped (down, daily cap, moderation, kill switch) | Information section message above the path: `draft.llm.title`, body by reason (`draft.llm.reason.unavailable`, `draft.llm.reason.cap`, `draft.llm.reason.paused`), plus `draft.llm.counts`. Every step shows `labelSource.deterministic`. The run-progress bar showed `run.stage.labellingSkipped`. Not an error. |
| **Owner decides** | a split with no single-field rule | Branch block in its owner-decides variant (`path.branch.ownerDecides`, `path.branch.ownerDecidesBody`); each arm keeps its count. |
| **Empty** | no draft and no run yet for this procedure | Empty-state block: `draft.empty.title`, `draft.empty.body`, action `home.row.find` (owner/admin) or `draft.empty.bodyReadOnly`. |
| **Not enough signal** | run finished with < 30 items or < 3 activities | Empty-state block `draft.signal.title` with `home.signal.items` / `home.signal.activities` as the body. No path drawn. |
| **SOP: empty** | nothing pasted yet | Rail shows `sop.empty.title`, `sop.empty.body`, the textarea (`sop.paste.label`, limit `sop.paste.limit`), button `sop.compare`. |
| **SOP: comparing** | mapping in progress | Button `isLoading`; groups show skeleton lines and `sop.comparing`. |
| **SOP: compared** | mapping done | Three groups, each with a count in its heading: practised-not-written (`sop.gap.practised.*`), written-never-practised (`sop.gap.written.*`), couldn't match (`sop.gap.unmatched.*`). Every mapped sentence shows `labelSource.sop` and a per-item control (`sop.match.confirm` / `sop.match.reject`). Written-never-practised items offer `sop.written.add` / `sop.written.leave`. The pasted text collapses to `sop.paste.collapsed` with `sop.paste.replace`. |
| **SOP: couldn't compare** | LLM unavailable for mapping | Error block `sop.error.llmTitle`, `sop.error.llmBody`, action `common.retry`. Text is saved. |
| **Partial** | some steps got suggested wording and some did not | Mixed chips (each step honest about its own source); the header says how many steps were worded (`draft.meta.labelLlmSome`). No page-level message. Case keys and summaries come from one Jira call, so a popover either lists both or shows `evidence.error` (M2-07). |
| **Error** | the draft fails to load | Error block `draft.error.title`, `draft.error.body`, `common.retry`. |
| **Success** | draft loaded | Layout above. Approve bar enabled for owner/admin. |
| **Read-only viewer** | viewer is not owner or admin | No approve bar, no row actions, no per-item controls. Information message `draft.readOnly`. |
| **Approved (read-only variant)** | opening an approved version from home | Header status `status.approved`; meta `draft.approved.meta` (approved by role, from N cases); no chips other than the final source; action `draft.approved.findAgain` (owner/admin) starts a new run that becomes draft v{n+1}. |

No durations anywhere on this screen. Teams come from the Team field (`path.team`); no person names.

## Agent surfaces (M2-11)

Shown on the procedure header whenever the work type has a current approved version, and in the
**Approved (read-only variant)**. No new screen: two additions built from existing components.

- **skill.md download.** A secondary button `skill.download` (accessible name `skill.downloadAria`)
  in the procedure bar after `history.open`. Full width at 375, auto from 768. Nothing is fetched until it
  is pressed (each press is an audited `skill_md` read).
  - Loading: the button is disabled with `aria-busy` and reads `skill.preparing`.
  - Success: the file `<slug>-v<N>.skill.md` saves through a Blob; a polite status line
    `skill.downloaded` follows, then a link button `skill.showCopy` / `skill.hideCopy` that discloses a
    read-only code textarea (`font.code`, label `skill.copyLabel`) with `skill.copy` and the status
    `skill.copied` / `skill.copyFailed`. The copy panel is always offered, because a download blocked by
    the iframe fails silently.
  - Empty (no approved version any more, or not found): information message `skill.none`.
  - Paused (kill switch): information message `skill.paused`.
  - Error: danger message, heading `skill.error.title`, body `skill.error.body`, `common.retry`.
- **Use with MCP clients.** A bordered section (h2 `mcp.title`, max 760 px) after the approved
  meta and the drift card: `mcp.body`; the server URL in a read-only code input (label `mcp.urlLabel`)
  with `mcp.copyUrl` and the status `mcp.copied` / `mcp.copyFailed`; then an ordered list,
  `mcp.adminNote` (Expose tools comes first: an MCP client can't sign in before it) and `mcp.clientNote`.
  Without a URL: information message `mcp.unavailable`, the steps still listed. At 375 the input and
  button stack; from 768 they share a row.

## Interactions and keyboard

- Skip links at the top (visible on focus): `draft.skip.path`, `draft.skip.sop`, `draft.skip.approve`.
- Tab order: breadcrumb → header badges → LLM notice (if any) → steps in order (evidence badge →
  row actions) → branch arms → exceptions (per-item controls) → outliers toggle → SOP rail (tabs at
  768/375) → approve bar.
- Evidence: Enter on a badge opens the popover; Esc closes and returns focus.
- Edit wording: row actions → `path.action.editWording` → inline edit; Enter saves; Esc cancels.
  Saving sets the chip to `labelSource.owner`.
- Paste SOP: textarea accepts plain text only (pasted formatting is stripped); `sop.compare` runs
  the mapping. Replacing the SOP re-runs it and clears earlier confirmations after a confirm dialog
  (`sop.replace.confirmTitle`, `sop.replace.confirmBody`, `sop.replace.confirmAction`).
- Approve: `draft.approve` opens `approve.md`. Pending suggestions are allowed; the dialog says they
  are left out.
- No "accept all" anywhere on this screen.

## Copy

| Key | English |
|---|---|
| `draft.breadcrumb.home` | Procedures |
| `draft.back` | Procedures |
| `draft.meta.found` | Found from {count, plural, one {# resolved case} other {# resolved cases}} |
| `draft.meta.honesty` | Steps, branches and counts come from the event log. The LLM only suggests wording, and you confirm it. |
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

Shared strings used here: `status.*`, `evidence.*`, `path.*`, `exceptions.*`, `outliers.*`,
`labelSource.*`, `run.stage.*`, `accept.*`, `common.*`, `home.row.find`, `home.signal.*`.

## Accessibility

- `h1` = work-type name; `h2` for "Steps" (visually hidden heading `draft.tab.procedure`),
  `exceptions.title`, `outliers.title`, `sop.title`; `h3` for each gap group.
- Steps are an ordered list; branch arms are `role="group"` with the condition as their name; the
  SVG path is `aria-hidden`.
- The approve bar is a `region` named `draft.skip.approve`; it never covers focused content (scroll
  padding equals its height, WCAG 2.4.11 Focus Not Obscured).
- Run progress announces stage changes politely; failures use a heading, not a repeating alert.
- Untrusted text (summaries, SOP sentences, comment quotes, status names) is rendered as text with
  `dir="auto"`, so right-to-left scripts display correctly.
- Contrast per `tokens.md`: chips 6.6:1 (LLM, light) and 7.8:1 (Jira name, light); SOP rail text
  on `surface.sunken` uses `color.text` (13.5:1 light) and `color.text.subtle` (7.4:1 light).
- Targets: 44 px at 375 (badges, menu items, per-item buttons, approve); 24 px minimum elsewhere.
