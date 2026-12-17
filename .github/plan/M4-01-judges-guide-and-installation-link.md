---
title: "M4-01 · Judges' guide (JUDGES.md), installation link, peer install swap (owner posts)"
milestone: "M4 · Submission"
labels: ["docs", "owner"]
blocked_by: ["M3-GATE"]
estimate: "4h"
resources: []
needs: ["P-08", "P-23", "P-26"]
---

## Context

Stage One of judging is pass/fail: the app must install from an **installation link** on a judge's
site and work exactly as shown in the video (PROJECT.md §1, disqualifiers). After that, the
**Technological Implementation** and **Presentation** criteria (20% each) depend on a judge reaching
the hero screens in minutes, without us. A judges' guide with the exact numbers they should see on
the sample turns "it seems to work" into "it matches, number for number" (PROJECT.md §7).

The guide must be honest about what each surface needs on the judge's site:
- Rovo must be enabled on the site (the agent, skill and action are Rovo modules; ADR-0009)
- Teamwork Graph publication needs an admin-created connection and is presented as **secondary**
  (ADR-0025); without it the product shows "Not connected: how to connect"
- MCP tools need the site admin to expose them per installation; the action and skill work
  regardless (architecture §9, ADR-0002)
- The install is Jira-only, with no Confluence scopes (ADR-0002) and no `licensing` in the manifest
  (it breaks the installation link)

Sample timestamps are seed-time, so the guide never quotes durations for sample data (ADR-0021).
Accuracy is quoted per noise level only; no "agent adherence %" (claims discipline in CLAUDE.md).

A peer install swap on the Devpost forum is the only test on a site we do not control. The owner
posts and replies; the worker drafts the post.

## Scope

1. **`JUDGES.md`** at the repo root, in this order:
   - **Install** — the installation link (production environment, from the developer console's
     Distribution page, "Start sharing your app"), install into **Jira only**, and the requirement
     lines, verbatim:
     - "Requires a site with Rovo enabled."
     - Teamwork Graph connection steps (exact admin path, copied from the M0-06 spike evidence and
       re-checked on the dev site with a screenshot in `docs/screenshots/`)
     - MCP exposure steps (exact admin path and the MCP client connection, from the M0-05 spike
       evidence and the organiser's answer on the rovo:mcp test path from M0-01)
   - **Version under test** — a line `Version under test: <filled by M4-06>` that M4-06 replaces
     with the release and the Forge production version (ADR-0016)
   - **Ten-minute path** — load the sample from the admin page → "Find the procedure" → open the
     evidence → paste the sample SOP → approve v1 → ask the Rovo agent → issue panel audit line →
     MCP and `skill.md` → a work type with no procedure → "Simulate new work" → drift alert →
     revise to v2. One screenshot per step from `docs/screenshots/`
   - **Expected numbers on the sample** — a table, one row per number a judge will see: cases
     loaded, steps in the draft, the evidence count for each spine step (e.g. "9 of 9"), branches
     and their rule, SOP gaps (practised-not-written, written-never-practised, couldn't-match),
     cases resolved by "Simulate new work", how many skip the legal check, the drift alert's
     k of N, conformance rate after the simulation. Every value is **derived** from the sample's
     ground truth (M2-04's handoff names its path) by running the domain functions, and written to
     `docs/evidence/sample-expected.json`; a test fails if `JUDGES.md` and that file disagree
   - **The sample SOP text** to paste (the one used in the storyboard), unless the product offers
     it in the UI, in which case say where
   - **What you will not see, and why** — no durations on sample data; deterministic labels when
     the daily LLM cap or kill switch is hit (ADR-0013); "Not connected" for Teamwork Graph;
     "not enough signal" below 30 resolved items or 3 activities
   - **Cleanup** — "Remove sample" and uninstall (data purged on uninstall, ADR-0026)
   - **Evidence** — links to `docs/evidence/` (noise-level P/R, pm4py cross-check, points test)
2. **`test/docs/judges-numbers.test.ts`** — computes the expected numbers from the ground truth
   through `src/domain` (mining, rules, conformance replay), compares them with
   `docs/evidence/sample-expected.json`, and checks that every value in the JUDGES.md table equals
   the JSON value for its key (each row carries its key in a code span). Add `test/` to the vitest
   include if M0-07's config does not cover it
3. **Installation link** recorded in `JUDGES.md` and in `.dev-refs.md` (its location, for the team)
4. **Peer install swap**: draft the forum post in `docs/outreach/peer-install-swap.md` (offer to
   install another team's app in return; ask them to follow JUDGES.md and report each expected
   number that differs). **The owner posts it on the Devpost forum** and handles replies. Results
   go on this issue as they arrive; defects become BL-01 items, and any that block a judge are
   fixed before M4-06's freeze

## Out of scope

- The production deploy and the final version line (M4-06)
- README and Devpost text (M4-02, M4-04)
- Installing on a peer's site ourselves, or posting to the forum (owner only)
- Changing product behaviour to match the guide: a mismatch is a bug ticket, not a doc edit

## Acceptance Criteria

- [ ] `JUDGES.md` has every section above, in order; the three requirement lines are present
      verbatim (grep below)
- [ ] The installation link is the production environment's "Start sharing your app" link and is
      the only installation link in the repo (grep below)
- [ ] `manifest.yml` has no `licensing` key and no Confluence scope (grep below)
- [ ] `npx vitest run test/docs` passes: every expected number in `JUDGES.md` equals the value
      derived from the ground truth
- [ ] No duration, "adherence %" or "returns it first" claim appears in `JUDGES.md`
- [ ] Every repo path cited in `JUDGES.md` exists and every screenshot it embeds is tracked
- [ ] The Teamwork Graph and MCP steps match the M0-05 / M0-06 evidence, re-checked on the dev site
      (screenshot paths on the issue)
- [ ] The swap post is drafted in `docs/outreach/peer-install-swap.md`; **the owner has posted it**
      (forum link on the issue); peer results recorded on the issue as they arrive
- [ ] `./scripts/landing-checks.sh --fast` passes

## Deliverables

- `JUDGES.md`
- `docs/evidence/sample-expected.json`
- `test/docs/judges-numbers.test.ts`
- `docs/screenshots/judges-*.png`
- `docs/outreach/peer-install-swap.md` (gitignored; owner posts)

## Validation Gate

```bash
set -euo pipefail
test -f JUDGES.md
grep -qF 'Requires a site with Rovo enabled.' JUDGES.md
grep -qiE 'Teamwork Graph' JUDGES.md && grep -qiE 'MCP' JUDGES.md
grep -qE '^Version under test:' JUDGES.md
[ "$(git grep -hoE 'https://developer\.atlassian\.com/console/install/[A-Za-z0-9?=&._-]+' | sort -u | wc -l)" -eq 1 ]
! grep -nE '^\s*licensing\s*:' manifest.yml || exit 1
! grep -nE 'confluence' manifest.yml || exit 1
! grep -niE 'adherence|returns it first|[0-9]+ ?(min|minutes|hours|days) (to resolve|per case)' JUDGES.md || exit 1
npx vitest run test/docs
for p in $(grep -oE '(docs|scripts|fixtures)/[A-Za-z0-9_./-]+\.(md|png|json|ts|sh)' JUDGES.md | sort -u); do
  git ls-files --error-unmatch -- "$p" >/dev/null || { echo "untracked: $p"; exit 1; }
done
test -f docs/outreach/peer-install-swap.md
./scripts/landing-checks.sh --fast
```

## Handoff → M4-06 (version line), M4-02 and M4-04 (link and numbers), M4-GATE

Comment with the installation link's location (not pasted into chat logs beyond the repo), the
expected-numbers table, the forum post link, and any peer-reported defects with their BL-01 ids.
M4-06 fills `Version under test:`; M4-02 and M4-04 quote the numbers from
`docs/evidence/sample-expected.json`, never retyped.
