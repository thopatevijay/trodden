# Changelog

## 1.0.4 (pending deploy)

Load sample on a peer tester's site stopped at its first seed step with a generic "Jira returned an
error Trodden didn't expect", and Remove sample seemed to do nothing (ADR-0021 amendment 2026-12-22).

### Fixed
- Seeding moves each sample case by the transition that reaches the step's status, read from Jira
  once per round, instead of transition IDs fixed when the workflow was created. A site whose Jira
  numbered the transitions itself now seeds. No transition into a status fails with its own reason.
- Each seed round first checks, as the app, the project permissions seeding uses (Browse projects,
  Create, Edit and Transition work items, Add comments). A missing one stops the round before any
  write, and the admin page names it with the fix: grant it to the atlassian-addons-project-access
  role in the sample project's permission scheme, then Resume.
- A refused status change, a refused Team edit and other Jira errors now show their HTTP status on
  the admin page ("Jira refused a status change (400).").
- Confirm dialogs (Remove sample, Delete it, kill switch, SOP replace, drift actions) open level with
  the button that opened them. The admin page's frame grows to its content, so a dialog centred in it
  could open out of sight.
- The sample's workflow and workflow scheme are reused only when they carry the sample tag and use
  the sample's own statuses; otherwise a new "… (TROD) 2" is created. A leftover workflow from an
  earlier install made a fresh Load sample fail at 0 of 52 (no transition into the new statuses).
- Remove sample also deletes the workflow and scheme it created (tagged only; one Jira still uses is
  kept and logged), and its message no longer claims more than was deleted.
- A workflow that offers transitions but none into the sample's next status fails at once and says
  to remove and load the sample again; only an empty transitions list is retried.
- A seed step that Jira doesn't let through (no transition into the status, or a 400 on the
  transition) is retried after 15, 30 and 60 s before Load sample stops. Two fresh installs failed
  their first Load sample this way, and a Load about a minute later succeeded: a new workflow is not
  usable by the app at once.

### Changed
- The Team field is set before a step only when the step's team differs from the previous one (Jira
  records no history for an unchanged value). Offline, a Load sample makes 328 Jira calls instead of
  430, and a 10-case Simulate batch 55 instead of 74. Concurrency (12) is unchanged.
- A failed seed or simulate round logs the HTTP status, the request path as a template and the keys
  of Jira's `errors` object, never Jira's message text.

No manifest, scope or migration change.

## 1.0.3

Shorter waits on the judges' guided path (docs/evidence/judge-path-timing.md).

### Changed
- Load sample and Simulate new work create twelve sample cases at a time, not six. Each case's own
  calls stay sequential. The number of Jira calls, the points and the counts are unchanged, and a
  Jira 429 still waits for Retry-After. Offline, the 52-case seed falls from 76 to 41 Jira round trips
  and a 10-case batch from 14 to 9 (one wave). From production's 28 to 30 s seed round, that is about
  16 s, and the simulate round goes from about 7 s to about 4.5 s. These are computed, not measured
  live (ADR-0021 amendment 2026-12-20).
- The `sample_seed_round` and `sample_simulate_round` log lines carry the round's wall time (`ms`), so
  `forge logs` separates the seed from the queue hop.

No manifest, scope, permission or migration change.

## 1.0.2 (unreleased,

Fixes from a peer's test on their own site (BL-01, M4-01) and the remaining small UI polish.

### Fixed
- Sample summaries now read "(sample seed #N)" (simulated: "(new sample, seed #N)"). The number is
  the seed index, and issues are created concurrently, so the old "(case 4)" beside TROD-5 looked like
  a mismatch in the evidence list. Applies to samples loaded from this version on.
- Admin Health: "Pending publications" now reads "N versions waiting for Teamwork Graph", with a line
  saying they publish once Teamwork Graph is connected (or on the next retry if it already is) and that
  Rovo agents, MCP clients and `skill.md` don't wait for it.
- SOP compare: while any suggested match is undecided, each summary count reads "N for now", the
  notice says the counts are provisional, and the SOP tab shows no count. Counting is unchanged:
  confirmed matches only, from the event log.
- Owner picker: an ARIA 1.2 list-autocomplete combobox. The listbox is exposed while it has options,
  the status line announces how many people were found, no option is active until an arrow key or the
  pointer moves to one, and the list no longer empties on every keystroke.
- Admin Teamwork Graph block: the shared Badge (link / link-broken) and danger Notice replace the CSS
  dot and error dot; the "How to connect" disclosure has a chevron.
- "Accepted from comments" says the activities aren't in the step counts.

### Docs
- JUDGES.md: where to confirm the install (the console shows no success message), and that the SOP
  summary settles once each match is confirmed.
- JUDGES.md and README: the "Ten-minute path" is now the "Guided path", with the measured time (a peer
  tester took about 25 minutes, mostly waiting for Load sample and Simulate new work).

No manifest, scope or permission change.

## 1.0.1 (2026-12-19)

Fixes from the final gate (M4-GATE, #51). On a fresh install, the first admin-page load raced three
migration runs that all failed, and the Health and Teamwork Graph panels stayed red until Try again.
A run refused for not enough signal showed as "Run failed" on project home.

### Fixed
- Concurrent first calls on a fresh install no longer fail setup. A failed migration run now retries
  with exponential backoff and jitter: at most 8 attempts, none started after 15 s. Every caller ends
  ready, or answers "Setting up…" and is ready on its next poll. A run that needed retries logs one
  `warn` line; only an exhausted run logs `error`. Migration failures now name the step, the Forge SQL
  code, the database code and the HTTP status (ADR-0023, amendment 2026-12-19).
- The admin Health panel and the Teamwork Graph block recover by themselves. They retry a failed load
  automatically (after 2, 4, 8, 16 and 16 s) and show their loading state meanwhile. The red error
  with Try again appears only after those retries. The Teamwork Graph block now polls while setup
  runs, as the Health panel already did. Past 2 s of loading, automatic retries included, both panels
  say "Still loading".
- Project home: a work type whose run was refused for not enough resolved history (for example the
  sample's Task, with 0 resolved items) now shows the neutral "Not enough signal" badge, not a red
  "Run failed". Under the badge it says which threshold was missed ("0 resolved items, needs 30"),
  and that reason replaces "Find the procedure" (home.md). The home list now returns each run's error
  code, plus a refusal's counts, so the badge can tell this refusal from a real failure.

No manifest, scope or permission change.

## 1.0.0 (2026-12-18)

The version deployed to production for judging. Production deploys freeze before 22 Dec 2026
(ADR-0009, ADR-0016); the Forge production version is recorded in `JUDGES.md`. Listed by demo
storyboard scene (media/video/script.md).

### 1:00 Find the procedure
- Project page lists work types; "Find the procedure" runs a queued, checkpointed discovery over the
  project's resolved Jira history (one active run per procedure, 429-aware requeue) (M1-03, M2-03).
- Mining: transition graph, frequency filter, spine, rework collapse, variants, outliers and
  "not enough signal"; single-attribute decision splits with at least 5 cases per leaf (M2-01, M2-02).
- Draft review: every step and branch carries its evidence count with a popover of the cases behind
  it; exceptions and outliers; labels written by Claude through Forge LLM, with a deterministic
  fallback, spend cap and kill switch (M2-06, M2-07).
- SOP gaps: paste or upload a written SOP and see practised-but-unwritten and
  written-but-never-practised steps, each mapping confirmed by the owner (M3-01, M3-02).
- Suggested activities from comments, accepted one by one (M3-08).
- Sample workspace: about 50 fictional refund cases created as real Jira data, resumable, removable
  (M2-04).

### 1:50 Approve v1
- Owner assignment, approval as an append-only version, version history and diff (M2-08).
- The approved page reads the stored version, so owner labels, rejections and accepted activities
  survive a reload (M4-09).

### 2:15 Agents follow v1
- Rovo action `get-approved-procedure`, Rovo skill and agent (M2-09, M2-10).
- `rovo:mcp` tools `list-procedures`, `get-approved-procedure`, `check-case`; `skill.md` render and
  download (M2-11).
- Issue panel: "approved vN · step x of y" and the "agent read v1 at …" audit line (M2-12).
- Teamwork Graph publication with an admin status block (connection state, published, pending and
  failed counts, Retry); the audience is re-listed only on an access change (M3-06, M4-08, M4-11).

### 2:55 Guard
- A work type with no approved procedure answers "No approved procedure"; every read checks BROWSE
  as the user and returns "not found" without access (M1-05, M2-09).

### 3:10 Drift
- Conformance replays newly resolved work against the approved graph (issue-event trigger, hourly
  reconciler); an unknown status is reported as "workflow changed", not drift (M3-03).
- Drift alerts with re-confirm, exception or revise to v2 (M3-04); "Simulate new work" on the sample
  admin page (M3-05).

### Across the app
- Observability: JSON logs with run IDs, timings, tokens and failures; admin health panel (M1-04).
- Privacy: roles, not names, by default; 90-day retention, account-ID purge, uninstall
  clean-up (M3-07).
- i18n catalogue, WCAG 2.2 AA pass with axe in CI, UI polish (M3-09, M4-07).
- A fresh install's migration race retries once inline instead of logging an error (M4-10).
- Production deploys stop at a dated freeze guard (`scripts/check-deploy-freeze.sh`) (M4-06).
