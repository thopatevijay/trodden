---
title: "M0-GATE · M0 gate: prerequisites green, spikes recorded, CI green, dev deploy from a clean install"
milestone: "M0 · Recon & Bootstrap"
labels: ["gate"]
blocked_by: ["M0-00", "M0-01", "M0-02", "M0-03", "M0-04", "M0-05", "M0-06", "M0-07", "M0-08", "M0-09"]
estimate: "1h"
resources: ["DEV_SITE"]
needs: ["P-01", "P-02", "P-04", "P-05", "P-07", "P-11", "P-12", "P-25"]
---

## Context

M1 builds the walking skeleton on four assumptions this milestone must prove, not assume: every
owner-only prerequisite is in place (so M1+ workers never wait unseen), the platform behaves as the
ADRs say (recorded fixtures exist for every adapter M1–M3 will write), the repo and CI hold every
change to the engineering standard, and the app deploys and migrates on a **fresh** install on the
dev site ([ADR-0016](../../docs/adr/0016-ci-and-deploy.md), [ADR-0023](../../docs/adr/0023-migrations-on-lifecycle.md)).
A gate waved through here turns into a broken demo on 21 Dec. Gates never defer features.

## Scope

Run `/gate M0-GATE` from a **clean state**:

1. A fresh clone of `main` into `$TMPDIR` (no warm `node_modules`, no local build output).
2. `python3 scripts/check-prereqs.py` (every required prerequisite present; this is the M0-00 handoff).
3. `npm ci`, then the full landing checks.
4. Fresh install on the clean dev site: `forge uninstall` the development install, confirm the spike
   apps from M0-02…06 are uninstalled, then `forge deploy -e development` and `forge install` from the
   clean clone, and confirm migrations ran from the lifecycle trigger. (The sample workspace does not
   exist until M2-04, so this gate proves the empty app installs and migrates; later gates load the
   sample through the UI.)
5. Check every spike's recorded fixtures and evidence, and the decisions they had to make.
6. Confirm CI is green on `main` and the deploy workflow's last development run is green.
7. Post the numbers table and AC results on the gate issue.

## Out of scope

- Fixing failures inside the gate: a failing AC means the owning ticket is reopened or a fix ticket is
  added, then the gate is re-run
- M1 work

## Acceptance Criteria

- [ ] `python3 scripts/check-prereqs.py` exits 0 (all required items present); the owner checklist on
      M0-00 is complete; standing approvals are listed in `CLAUDE.md`
- [ ] M0-01: every organiser question is posted (URLs in `.dev-refs.md`); answered ones are ticked in
      `PROJECT.md` §1; unanswered ones have BL-01 entries with fallbacks
- [ ] M0-02: `docs/evidence/sample-schema-plan.md` has `**Decision:** Plan A` or `Plan B`, the criterion,
      and fixtures for every step; ADR-0021 has the dated update
- [ ] M0-03: `fixtures/jira/` P1–P9 present; ADR-0020 has the "Measured (M0-03)" section
- [ ] M0-04: `fixtures/llm/` L0–L10 present; `docs/evidence/llm-cost.md` gives the per-discovery cost
      and total spike spend ≤ $0.50
- [ ] M0-05: the agent passed safety screening (or a BL-01 blocker exists and the owner was told);
      `app.rovo` result and the "Expose tools" path recorded; MCP `tools/list` fixture present
- [ ] M0-06: `docs/evidence/teamwork-graph.md` gives principal types, indexing result and the
      connection path; fixtures present
- [ ] Every fixture under `fixtures/` passes the scrub check (no real hostname, account ID or email)
- [ ] M0-07: from the clean clone, `npm ci` and `./scripts/landing-checks.sh` (full level) pass; CI green
      on `main`; feedback-loop numbers recorded
- [ ] M0-08: fresh `forge install` on the clean dev site succeeds and `forge logs` shows the migrations
      line with `v000_app_meta` applied; the deploy workflow's latest development run is green; the
      installation link is recorded
- [ ] M0-09: all seven screen specs and the design-system files pass M0-09's validation block
- [ ] `docs/evidence/feedback-loops.md` has measured rows for unit tests, landing checks, PR CI and
      deploy + reinstall
- [ ] Gate comment posted with the AC table (PASS/FAIL + evidence per row)

## Deliverables

- Gate comment on this issue (AC table, measured numbers, fresh-install log excerpt with no secrets)
- Screenshots, if any, in `.review/M0-GATE/` (gitignored)

## Validation Gate

```bash
set -euo pipefail
repo=$(git rev-parse --show-toplevel)
python3 "$repo/scripts/check-prereqs.py"
work=$(mktemp -d "$TMPDIR/m0gate.XXXX")
git clone --quiet "$repo" "$work/trodden" && cd "$work/trodden"
npm ci
./scripts/landing-checks.sh
npm run build:ui   # static/ui/build is gitignored: forge deploy and the manifest resource check need it
node scripts/validate-manifest.mjs
python3 scripts/check-plan.py
# spikes recorded
grep -qE '^\*\*Decision:\*\* Plan (A|B)$' docs/evidence/sample-schema-plan.md
grep -q 'Measured (M0-03)' docs/adr/0020-scaling-in-points.md
for d in sample-schema jira llm rovo teamwork-graph; do ls fixtures/$d/* >/dev/null; done
for f in docs/evidence/{sample-schema-plan,jira-points,llm-cost,rovo-surfaces,teamwork-graph,feedback-loops}.md; do test -s "$f"; done
if grep -rnE '[a-z0-9-]+\.atlassian\.net' fixtures | grep -v 'example\.atlassian\.net'; then echo "forbidden match above"; exit 1; fi
if grep -rnE '712020:|"(accountId|atlassianAccountId)": *"[0-9a-f]{24}"' fixtures; then echo "forbidden match above"; exit 1; fi
# design specs
for s in home draft-review approve drift history issue-panel admin; do test -s docs/design/screens/$s.md; done
# CI and deploy workflow green on main
gh run list --branch main --workflow ci.yml --limit 1 --json conclusion | jq -e '.[0].conclusion == "success"'
gh run list --branch main --workflow deploy.yml --limit 1 --json conclusion | jq -e '.[0].conclusion == "success"'
# fresh install on the clean dev site; FORGE_* come from the worker's environment per M0-00 (never printed)
: "${FORGE_DEV_SITE:?FORGE_DEV_SITE not set: see python3 scripts/check-prereqs.py}"
forge uninstall --non-interactive --site "$FORGE_DEV_SITE" --product jira -e development || true
forge deploy -e development --non-interactive
forge install --non-interactive --site "$FORGE_DEV_SITE" --product jira -e development
forge logs -e development --since 10m | grep '"event":"migrations"' | grep -q 'v000_app_meta'
```

## Handoff

- **M1-01, M1-02, M1-03, M1-05** start only after this gate passes. M1-03 needs: the deploy workflow,
  the fixtures in `fixtures/jira/`, and the design specs; M2-04 needs the Plan A/B decision.
- Gate comment: the AC table, measured feedback-loop numbers, the spike decisions in one line each
  (Plan A/B; points per discovery; LLM cost per discovery; screening result; TWG indexed yes/no), and
  any BL-01 entries opened. Then `/gate` step 8 runs the post-gate backlog sweep.
