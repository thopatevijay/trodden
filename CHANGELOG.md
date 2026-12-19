# Changelog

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
