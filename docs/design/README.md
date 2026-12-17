# Trodden design

Specs for every Trodden screen. Every `frontend` ticket builds to these files, and the `ui-reviewer`
agent judges built screens against them. The designer does not approve its own UI.

- Design skill: the `frontend-design` skill **was installed and loaded** for this work (M0-09,
  2026-12-12). Its rules were applied together with the ux-designer rules.
- Files: [`tokens.md`](tokens.md) (Atlaskit token map, status semantics, contrast),
  [`components.md`](components.md) (shared components), [`copy.md`](copy.md) (every string, by key),
  [`screens/`](screens/) (seven screen specs).

## 1. Who uses it

| User | Device and context | Language and skill | The one job they came to do | Main screens |
|---|---|---|---|---|
| **Process owner** (primary; e.g. a finance ops lead) | Laptop, 1280 to 1440 wide, Jira project page, focused session of 5 to 15 minutes | English UI (catalogue, more later); knows the work deeply, not process mining | Approve a procedure they can defend, step by step, from their own cases | home, draft-review, approve, drift, history |
| **Team member / new joiner** | Laptop or a narrow window; the Jira issue view, panel 320 to 480 wide; sometimes a phone browser (375) | Plain English; new to the work | Know the next step on the item in front of them | issue-panel |
| **Agent builder** | Desktop, with Rovo or an MCP client open beside Jira | Technical | Check exactly which version agents read, and when | history, issue-panel, admin |
| **Auditor / manager** | Desktop, occasional | Non-technical; reads carefully | See who approved what, from how many cases, and what changed | history, drift |
| **Site admin** | Desktop, Jira admin settings | Jira-admin fluent | Install, load the sample, set owners and limits, watch health | admin |
| **Hackathon judge** | Laptop at 1440, an unfamiliar Jira site, about three minutes, following the judges' guide | English; knows Jira, not Trodden | Understand what Trodden does from the first screen, then see a step's evidence | admin (Load sample), home, draft-review |

**The judge test.** The home screen must explain itself without the video: one sentence of what
Trodden does, the sample work type ready with one primary action, and every number on screen
clickable to its cases. If a judge cannot answer "where did this step come from?" in two clicks, the
screen fails.

## 2. Direction: the trodden path

Trodden finds the path a team has worn into its work. The interface makes that literal in exactly
one place and stays quiet everywhere else.

- **The one bold element: the evidence path.** On the draft and the approved procedure, steps hang
  from a single vertical line. The line segment into each step is drawn at a weight set by its
  support: a step taken in 9 of 9 cases is a full, worn line; a step taken in 3 of 9 is thin;
  outliers are dotted side tracks. Branches fork off the line with the rule written beside the fork
  ("when Amount > 500"). The weight only repeats what the text says ("9 of 9 cases"), so nothing is
  lost without it. This is the screen people remember, and it is built from Atlaskit primitives,
  one SVG line and tokens (see `tokens.md` §6).
- **Everything else is Jira-native and calm.** Atlaskit components, Atlassian Sans through the
  typography tokens, the host's light or dark theme, `elevation.surface` backgrounds. No gradient
  heroes, no illustrations, no emoji, no decorative cards. A judge should feel Trodden belongs inside
  Jira.
- **Numbers are typeset as evidence.** Counts use tabular figures (`font-variant-numeric:
  tabular-nums`) so "9 of 9" and "31 of 50" align down a column. Counts are always "n of N", never a
  percentage.
- **Left-aligned, one reading column.** Main content is a single left-aligned column capped at
  72 characters for prose (`trodden.measure`), with a right rail only at 1024 and up. Nothing is
  centred except empty-state blocks.
- **Structure carries meaning.** Step numbers appear because steps are a sequence. Borders separate
  things that differ (a branch, a gap group), not every item. No uppercase eyebrow labels; no
  middle-dot meta strings; no arrow glyphs appended to links.
- **One motion moment.** When a run finishes, the evidence path draws from top to bottom once
  (400 ms). Everything else changes in place. `prefers-reduced-motion: reduce` turns the draw off.

## 3. Principles

1. **Evidence over decoration.** Every step shows "n of N cases" as an evidence badge that opens the
   cases. Every status links to its reason (a drift badge opens the alert; "Not enough signal" says
   which threshold failed; a failed run says why).
2. **The event log decides; the LLM words.** Steps, branches, counts and order come from the event
   log. The LLM only proposes wording and SOP mappings, and every one carries a label-source chip.
   The owner confirms. Copy never credits the LLM with finding anything.
3. **Status is never colour alone.** Every status is icon + label + colour, from the table in
   `tokens.md` §4. Colour is the third, redundant signal.
4. **Calm density.** A process owner sees the whole procedure (6 to 12 steps) on one 1440 screen
   without scrolling the steps column. Secondary detail lives one click away in popovers.
5. **Honest copy.** See §4. Nothing claims more than the data shows.
6. **Live, not refresh.** While a run is active, the screen polls every 2 s (ADR-0010) and shows the
   current stage and its count ("Reading resolved work: 32 of 50"). Never a bare spinner: any wait
   longer than 1 s names what is happening.
7. **Every state designed.** Each spec has a `## States` section: loading, empty, error, partial,
   success and its screen-specific states.
8. **Every script renders.** Text comes from the catalogue; work-type, status, field and team names
   come from Jira at read time (ADR-0024) and may be in any script. Never truncate a name without a
   tooltip and full text for screen readers; allow wrapping; never set fixed heights on text rows.
9. **WCAG 2.2 AA at minimum.** Contrast pairs in `tokens.md`; visible focus (`color.border.focused`,
   2 px); full keyboard paths in every spec; targets at least 44 x 44 px at 375 and 24 x 24 px
   elsewhere (WCAG 2.5.8), 32 px Atlaskit default buttons on desktop; axe in CI.
10. **Untrusted text is shown as text.** Issue summaries, comments, SOP sentences, status and field
    names are rendered as plain text, never HTML or Markdown, and length-capped with "Show more"
    (ADR-0012).

## 4. Copy rules

These apply to every string in [`copy.md`](copy.md).

- **Plain language, sentence case, active verbs.** Buttons say what happens: "Find the procedure",
  "Approve v1", "Revise to v2". The same action keeps the same name through the flow ("Approve v1"
  button, "v1 approved" flag).
- **Counts are "n of N cases".** Never a percentage, never "most" or "usually" without the number.
  No compliance-rate or conformance percentages anywhere; conformance is "8 of the last 10 cases
  followed v1".
- **Never attribute findings to the AI or to the LLM.** The event log finds steps. The LLM "suggests
  wording" or "suggests a match", and the chip says so. Never call the product "AI-powered".
- **Sample data never shows durations.** Sample timestamps are seed-time (ADR-0021). No screen in this
  version shows case or work durations at all; time-of-event stamps (approved at, agent read at) are
  real events and are shown in the viewer's time zone (ADR-0018). **One exception (M1-04, ticket
  #16):** the admin health panel shows Trodden's own processing time per run step ("Read in 820 ms"),
  measured by the app when the run executes, so it is real on sample data too. It never describes how
  long a case or a status took.
- **Teams and roles, not people.** Approvers and owners appear as a role ("the procedure owner", "a
  project admin") and, where known, a team. Person names and avatars appear only when the owner
  turns on "Show names" (ADR-0026). The admin user picker is the one place names are unavoidable,
  because it assigns a person.
- **No access means "not found".** Never say "you don't have permission to see the X procedure",
  and never name the owner to someone without access (ADR-0011).
- **Errors say what happened and what to do next,** in the product's voice, without apology. Empty
  states invite one action.
- **Agents are named for what they are.** "Rovo agent", "MCP client", "skill.md". Never claim agents
  always follow the procedure; say "agent read v1 at 10:42" (an audited fact).
- **Numbers and money.** Thresholds are plain numbers with an optional currency from the field
  (ADR-0018): "Amount > 500", or "Amount > 500 USD" when a currency is set. Format with
  `Intl.NumberFormat` in the viewer's locale.
- **Strings live in the catalogue.** Keys follow `<screen>.<area>.<element>`; shared strings use
  `common.*`, `status.*`, `evidence.*`, `path.*`, `run.*`, `labelSource.*`. Counts use ICU plurals.
  Interpolated Jira text (`{workType}`, `{status}`, `{team}`) is inserted as text, never markup.

## 5. Layout grid

Breakpoints are the Atlaskit `@atlaskit/primitives` responsive breakpoints. The three reference
widths each spec designs for:

| Reference width | Atlaskit breakpoint | Grid |
|---|---|---|
| **375** (phone, narrow panel) | `xxs` (0 to 479) | one column, 16 px side padding (`space.200`), 44 px targets |
| **768** (tablet, split window) | `sm` (768 to 1023) | one column, 24 px padding (`space.300`), secondary content below or in tabs |
| **1440** (laptop, judge's screen) | `lg` (1440 to 1767) | main column max 760 px + right rail 360 px, 32 px gutter (`space.400`), page padding `space.400` |

Custom UI renders inside Jira's frame, so "1440" means the Jira viewport; the app's iframe is narrower
by the Jira sidebar (about 240 to 280 px when expanded). Specs size against the iframe, using
container width, not the window.

## 6. Storyboard coverage

| Time | Scene | Spec |
|---|---|---|
| 1:00 | Find the procedure; open "9 of 9"; paste the SOP and see the gaps | `screens/home.md`, `screens/draft-review.md` |
| 1:50 | Approve v1 | `screens/draft-review.md`, `screens/approve.md` |
| 2:15 | Agent follows v1; issue panel "Agent read v1 at …" (the only agent-read proof); MCP and `skill.md` | `screens/issue-panel.md` |
| 2:55 | Guard: a work type with no procedure gets "No approved procedure" | `screens/home.md` |
| 3:10 | Simulate new work; drift alert; revise to v2; version history | `screens/admin.md`, `screens/drift.md`, `screens/approve.md`, `screens/history.md` |
| 3:40 | Generality (any work type with enough history), bonus modules | `screens/home.md`, `screens/admin.md` |

Before 1:00 the judge loads the sample from the admin page (`screens/admin.md`, off-camera in the
video, step one in the judges' guide).

## 7. Shared copy

| Key | English |
|---|---|
| `common.product` | Trodden |
| `common.retry` | Try again |
| `common.reload` | Reload |
| `common.cancel` | Cancel |
| `common.close` | Close |
| `common.showMore` | Show more |
| `common.showLess` | Show less |
| `common.learnMore` | How this works |
| `common.notFound.title` | Not found |
| `common.notFound.body` | This page doesn't exist, or you don't have access to the project. |
| `common.loading.slow` | Still loading. Jira is responding slowly. |
| `common.sampleData` | Sample data |
| `common.sampleData.note` | Fictional refund cases created on this site. Durations are hidden because sample timestamps are from setup time. |
| `common.killSwitch.banner` | An admin has paused Trodden's LLM use and agent responses. Procedures stay readable here. |
| `common.settingUp` | Setting up… |
| `common.settingUp.body` | Trodden is preparing its storage on this site. This usually takes a few seconds. |
| `common.roleOwner` | the procedure owner |
| `common.roleAdmin` | a project admin |
| `common.you` | you |
| `common.ownerTeam` | {role} ({team}) |
| `common.at` | {date, date, medium} at {date, time, short} |
