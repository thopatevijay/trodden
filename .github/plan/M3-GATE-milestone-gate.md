---
title: "M3-GATE · M3 gate: the full storyboard runs for real on a clean dev site"
milestone: "M3 · Watch & Trust"
labels: ["gate"]
blocked_by: ["M3-01", "M3-02", "M3-03", "M3-04", "M3-05", "M3-06", "M3-07", "M3-08", "M3-09", "M3-10", "M3-11"]
estimate: "1h"
resources: ["DEV_SITE"]
needs: ["P-01", "P-02", "P-05", "P-07", "P-08", "P-11", "P-12", "P-13", "P-14", "P-15", "P-16", "P-22"]
---

## Context

M3 · Watch & Trust is done only when **the whole demo storyboard (PROJECT.md §2) runs for real**, from
a clean state, exactly as a judge will see it. The video (M4-03) may show only what this gate proves.
"Not working as shown in the video" disqualifies an entry (PROJECT.md §1). All five rubric criteria
depend on it.

Gates never defer features. A failure means fix and re-run, never "known issue".

## Scope

**Start from a clean state.** Never a warm environment:
1. Remove the sample through the admin UI if it exists.
2. `forge uninstall` from the dev site.
3. Verify the app's data is gone after reinstall, as M3-07 documented.
4. `forge deploy -e development` from `main`, then a **fresh** `forge install`.
5. Migrations run on install ([ADR-0023](../../docs/adr/0023-migrations-on-lifecycle.md)): the UI
   shows "Setting up…" and then ready.
6. Load the sample **through the admin UI**.
7. **Find the demo items by summary and label, never by key.** The seeder creates cases concurrently,
   so keys change on every reseed (a reseed moved the $720 item from TROD-51 to TROD-50; BL-01
   7702805344). The $720 item is the `trodden-sample` item "Refund over policy limit: $720 Enterprise
   account"; the guard item is "Vendor payment exception". If the trajectory set is re-run, create the
   two eval items with exactly the summaries and label in `evals/trajectory/expected.json` and find
   all four with `node evals/trajectory/score.mjs --jql`. Record the keys found on the day in the
   scene log.

**Walk the storyboard.** For each scene, record the time, the observed result and the issue keys in
`docs/evidence/m3-gate.md`. Screenshots go in `.review/M3-GATE/` (gitignored).

| Time | Scene | Must be observed |
|---|---|---|
| 0:30 | Before | A stock Rovo agent improvises steps for the $720 enterprise refund (no Trodden involved; noted as stock) |
| 1:00 | Discover | As project admin: create the procedure and assign the owner. As owner: "Find the procedure" on the ~50 sample cases finishes; the draft shows steps, branches and exceptions; "9 of 9" opens the evidence popover |
| 1:00 | SOP | "Use the sample SOP" → per-item confirm → exactly **2 practised, not written** and **1 written, never practised ("0 of n")** (M3-01/M3-02) |
| — | Suggestions | With "Suggest from comments" on: at least one quoted suggestion, accepted individually, shows "suggested" and its quote (M3-08) |
| 1:50 | Approve | Approve v1; the version history shows the approver's role (names hidden by default, M3-07) |
| 2:15 | After | Trodden's Rovo agent calls the action, follows v1, names the finance-approval team and the legal check, and cites "v1, approved by…"; the issue panel shows "agent read v1 at …"; an MCP client's `get_procedure` returns the same v1; `skill.md` downloads and matches |
| 2:55 | Guard | A work type with no procedure → "No approved procedure" from the agent and MCP |
| 3:10 | Watch | "Simulate new work" → 10 resolved cases, 6 skipping the legal check → a drift alert ("6 of the last 10") **within 2 min** of the last resolution → Revise → new run → approve **v2** → the version history shows v1 and v2 with the diff; later checks use v2 |
| — | Teamwork Graph | The v1/v2 publication is **Published** and found in Rovo search, **or** the "Not connected: how to connect" state with Retry, if no connection exists on the site (M3-06) |
| — | Trust | The admin health panel shows the runs, today's spend and pending publications; the conformance rate is shown; a status unknown to v2 (if safely creatable on the sample) shows "Workflow changed since v2", not an alert |

**Evidence present.** `docs/evidence/pm4py-crosscheck.md` (M3-10); `docs/evidence/points-load-test.md`
and ADR-0020's "Measured" section (M3-11); `docs/evidence/privacy.md` (M3-07);
`docs/evidence/teamwork-graph.md` (M3-06); `docs/evidence/simulate-new-work.md` (M3-05).

**CI and landing.** CI is green on `main` (including the M3-09 `a11y` step), and
`./scripts/landing-checks.sh` passes at the full level.

## Out of scope

- Production deploys. M3 proves the development environment; the production release and the freeze
  are M4-06 ([ADR-0016](../../docs/adr/0016-ci-and-deploy.md)), and no production deploy may happen
  after the freeze before 22 Dec.
- New features or fixes inside the gate: a failure opens or reopens the owning ticket

## Acceptance Criteria

- [ ] The clean state is proven:
  - uninstall, then fresh install, on the dev site
  - migrations complete
  - no procedures, runs or SOP left from before (checked in the UI and noted)
  - the sample is loaded through the UI
- [ ] Every scene in the table is observed as written, with times and keys in
      `docs/evidence/m3-gate.md`
- [ ] The SOP gaps are exactly 2 + 1. The drift alert appears ≤ 2 min after the last simulated case
      resolves (measured). v2 is approved and in the history
- [ ] Teamwork Graph shows Published (and found in Rovo search) **or** "Not connected" with Retry.
      Which one is recorded
- [ ] Person names are hidden by default. No email appears anywhere in the UI or the agent
      responses
- [ ] The manifest has no Confluence scopes and no `licensing` (ADR-0002); `validate-manifest`
      passes
- [ ] All five evidence files exist, and ADR-0020 has measured numbers
- [ ] `python3 scripts/check-prereqs.py` passes. CI is green on `main`. `./scripts/landing-checks.sh`
      (full) passes. `python3 scripts/check-plan.py` passes

## Deliverables

- `docs/evidence/m3-gate.md` (the scene log: times, issue keys, versions, alert text, the Teamwork
  Graph state)
- `.review/M3-GATE/` screenshots (gitignored)

## Validation Gate

```bash
set -euo pipefail
python3 scripts/check-prereqs.py
python3 scripts/check-plan.py
git checkout main && git pull --ff-only
npm ci
./scripts/landing-checks.sh
npm run build:ui   # static/ui/build is gitignored: forge deploy and the manifest resource check need it
node scripts/validate-manifest.mjs
! grep -nE 'confluence|licensing' manifest.yml
gh run list --branch main --limit 1 --json conclusion -q '.[0].conclusion' | grep -qx success
# clean state (flags checked with `forge <cmd> --help` on the day)
forge uninstall --site "$FORGE_DEV_SITE" --product jira -e development
forge deploy -e development --non-interactive
forge install --site "$FORGE_DEV_SITE" --product jira -e development --non-interactive
# walk the storyboard in the UI, Rovo chat and the MCP client; then:
for f in pm4py-crosscheck points-load-test privacy teamwork-graph simulate-new-work m3-gate; do
  test -s "docs/evidence/$f.md"
done
grep -n 'Measured' docs/adr/0020-scaling-in-points.md
grep -nE '2 practised|practised, not written' docs/evidence/m3-gate.md
grep -nE 'v2' docs/evidence/m3-gate.md
grep -nE 'Published|Not connected' docs/evidence/m3-gate.md
```

## Handoff

- **M4-01** (judges' guide) and **M4-03** (video) need `docs/evidence/m3-gate.md`: the exact click
  path, timings, expected numbers and alert text they may show.
- **M4-02** needs the evidence file list.
- Then run the post-gate backlog sweep (`/gate` step 8).
