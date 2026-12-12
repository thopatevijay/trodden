---
title: "M1-GATE · M1 gate: the walking skeleton works from a clean install in production"
milestone: "M1 · Walking Skeleton"
labels: ["gate"]
blocked_by: ["M1-01", "M1-02", "M1-03", "M1-04", "M1-05"]
estimate: "1h"
resources: ["DEV_SITE"]
needs: ["P-01", "P-02", "P-05", "P-07", "P-08", "P-11", "P-12", "P-13"]
---

## Context

M2 builds discovery, review, approval and every agent surface on top of the skeleton. Each of
those assumes the M1 layers already work on a real site: migrations on install
([ADR-0023](../../docs/adr/0023-migrations-on-lifecycle.md)), a queue consumer carrying only IDs
([ADR-0005](../../docs/adr/0005-async-pipeline.md)), Jira collection, a draft built from the event
log ([ADR-0008](../../docs/adr/0008-llm-for-wording-only.md)), permissions and audit
([ADR-0011](../../docs/adr/0011-authorization.md)), logs and the health panel
([ADR-0015](../../docs/adr/0015-observability.md)). This gate proves it **from a clean state**, in
the production environment judges install, not on a warm development install. Gates never defer
features: a failing AC means fix, then re-run.

## Scope

Run `/gate M1-GATE` from a clean state:

1. Fresh clone of `main`, `npm ci`, full `./scripts/landing-checks.sh`, CI green on the head commit
2. Uninstall every Trodden environment from the dev site, then a **fresh** `forge install` of the
   **production** environment (built by the deploy workflow from `main`); migrations run on the
   install lifecycle event
3. Data: the sample loader arrives in M2-04, so this gate uses the spike project with resolved
   history recorded in `.dev-refs.md` (the same one M1-03 used), driven only through the UI
4. Walk every AC; record evidence and numbers on the gate issue

## Out of scope

- Anything in M2 (mining quality, approval, agent surfaces, sample workspace)
- Re-deploying production from a branch: production is deployed only by the workflow, from `main`

## Acceptance Criteria

- [ ] All of `M1-01`…`M1-05` are closed with handoff comments
- [ ] CI is green on the head of `main`; `./scripts/landing-checks.sh` (full level) passes on a
      clean clone
- [ ] **M1-01**: after the fresh install, the project page shows "Setting up…" at most briefly,
      then the work-type list; `forge logs -e production` shows the migrations ran once
- [ ] **M1-02**: `npx vitest run src/domain` passes; the domain-import check passes
- [ ] **M1-03**: on the fresh production install, choosing a work type on the spike project shows
      progress and then a draft whose every step shows "n of N cases"; a second click while running
      reuses the same run; measured: cases collected and run duration (target: under 60 s for
      ≤ 100 cases)
- [ ] **M1-04**: every log line of that run carries its `runId`; the admin health panel shows the
      run with its timings and the empty-state text for spend and publications
- [ ] **M1-05**: a user without BROWSE on the spike project gets the same "not found" as for a
      missing run (checked with a second test account or by the recorded-fixture test if the owner
      has no second account, stated on the issue); the guard test proves every resolver is guarded
- [ ] Evidence posted on the gate issue: production app version, run ID, numbers table, screenshots
      in `.review/M1-GATE/` (README-worthy ones copied to `docs/screenshots/`)

## Deliverables

- Gate result comment on the issue (AC table with PASS/FAIL and evidence, numbers table)
- `.review/M1-GATE/` screenshots (gitignored); optional `docs/screenshots/m1-gate-*.png`

## Validation Gate

```bash
set -euo pipefail
python3 scripts/check-prereqs.py --ticket M1-GATE
tmp=$(mktemp -d "$TMPDIR/m1-gate.XXXX")
git clone -q "$(git remote get-url origin)" "$tmp/c" && cd "$tmp/c"
npm ci
./scripts/landing-checks.sh
gh run list --branch main -L 1 --json conclusion -q '.[0].conclusion' | grep -qx success
npx vitest run src/domain src/adapters src/handlers
node scripts/validate-manifest.mjs
# clean site: remove every environment's install, then a fresh production install
forge uninstall -e development --site "$FORGE_DEV_SITE" --product jira --non-interactive || true
forge uninstall -e production --site "$FORGE_DEV_SITE" --product jira --non-interactive || true
forge install -e production --site "$FORGE_DEV_SITE" --product jira --non-interactive
# after the UI walk-through (Scope 3):
forge logs -e production --since 30m > "$tmp/prod.log"
grep -c '"runId"' "$tmp/prod.log"
grep -ci "migrat" "$tmp/prod.log"
```

## Handoff → M2-01…M2-12, M2-GATE

Comment the gate result (PASS/FAIL per AC), the production version, the numbers table, and the
installation state of the dev site after the gate (production installed, development not), so M2
tickets know where to deploy. On PASS, `/gate` step 8 starts the post-gate backlog sweep.
