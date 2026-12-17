---
title: "M4-06 · Production release v1.0, deploy freeze, version recorded in the judges' guide"
milestone: "M4 · Submission"
labels: ["infra"]
blocked_by: ["M4-01", "M4-07", "M4-08", "M4-09", "M4-10", "M4-11"]
estimate: "2h"
resources: ["DEPLOY"]
needs: ["P-07", "P-19", "P-21", "P-25"]
---

## Context

Judges install the **production** environment through the installation link, during 5 Jan → 3 Feb
2027. `app.rovo` metadata becomes required on 5 Jan 2027 and today's CLI rejects it, so no hotfix
is possible during judging: production deploys **freeze before 22 Dec** and the version under test
is recorded in the judges' guide (ADR-0009, ADR-0016). The app must work exactly as shown in the
video (disqualifier), so the version frozen here is the one M4-GATE re-checks against the video.

The production deploy runs only from the deploy workflow, with the owner's approval (ADR-0016).
The manifest keeps no `licensing` and no Confluence scope (ADR-0002).

## Scope

1. **Release**: `package.json` version `1.0.0`; a `CHANGELOG.md` entry for 1.0.0 (what ships, per
   storyboard scene); annotated tag `v1.0.0` on the `main` commit that passed M3-GATE plus the M4-01
   peer-swap fixes and the M4-07 to M4-11 product fixes
2. **Deploy**: run the production deploy workflow (from M0-08) on `v1.0.0`; **the owner approves**
   the environment gate. Must finish before **22 Dec 00:00 IST (21 Dec 18:30 UTC)**
3. **Record**: replace `Version under test: <filled by M4-06>` in `JUDGES.md` with
   `Version under test: v1.0.0 (Forge production version <x.y.z>, deployed <date> UTC)`, where
   `<x.y.z>` is the version the developer console shows for the production environment
4. **Freeze guard**: `scripts/check-deploy-freeze.sh [now-iso8601]` exits non-zero for any time at
   or after `2026-12-21T18:30:00Z`; the production job in the deploy workflow runs it as its first
   step, so a production deploy after the freeze fails in CI. Development deploys are unaffected.
   Lifting the freeze after judging needs an ADR update, not a flag
5. **`app.rovo` branch**: confirm a branch with the `app.rovo` change exists and is not deployed
   (ADR-0009); create `release/app-rovo` from `v1.0.0` with that manifest change if no earlier
   ticket did. It is not merged
6. **Check** after deploy: the deploy log names the production environment and the version the
   developer console shows matches the one recorded in `JUDGES.md`. The live install through the
   link on a clean site is M4-GATE's job

## Out of scope

- Any feature or fix not already merged (a late fix is its own ticket, landed before this runs)
- Deploying `marketplace/listing` (M4-05)
- Production deploys after the freeze, for any reason

## Acceptance Criteria

- [ ] `package.json` version is `1.0.0`; tag `v1.0.0` exists and points at a `main` commit with green CI
- [ ] The production deploy workflow run for `v1.0.0` succeeded before 21 Dec 18:30 UTC (run URL on
      the issue; the owner approved it)
- [ ] `JUDGES.md` has the filled `Version under test:` line with the Forge production version; no
      placeholder remains
- [ ] `scripts/check-deploy-freeze.sh 2026-12-21T18:29:59Z` exits 0 and
      `scripts/check-deploy-freeze.sh 2026-12-21T18:30:00Z` exits non-zero
- [ ] The deploy workflow's production job runs the freeze guard first (grep below)
- [ ] `manifest.yml` at `v1.0.0` has no `licensing` and no Confluence scope
- [ ] The `app.rovo` branch exists and is not merged into `main`
- [ ] `./scripts/landing-checks.sh` (full) passes on `v1.0.0`

## Deliverables

- `package.json`, `package-lock.json` (version bump), `CHANGELOG.md`, tag `v1.0.0`
- `scripts/check-deploy-freeze.sh`, the deploy workflow under `.github/workflows/` (freeze step)
- `JUDGES.md` (version line)
- Branch `release/app-rovo`

## Validation Gate

```bash
set -euo pipefail
[ "$(node -p "require('./package.json').version")" = "1.0.0" ]
git rev-parse -q --verify 'refs/tags/v1.0.0^{commit}' >/dev/null
git merge-base --is-ancestor v1.0.0 origin/main
./scripts/check-deploy-freeze.sh 2026-12-21T18:29:59Z
! ./scripts/check-deploy-freeze.sh 2026-12-21T18:30:00Z || exit 1
grep -rqF 'check-deploy-freeze.sh' .github/workflows/
grep -qE '^Version under test: v1\.0\.0 \(Forge production version [0-9]+\.[0-9]+\.[0-9]+' JUDGES.md
! grep -qF '<filled by M4-06>' JUDGES.md || exit 1
! git show v1.0.0:manifest.yml | grep -nE '^\s*licensing\s*:|confluence' || exit 1
git rev-parse -q --verify refs/remotes/origin/release/app-rovo >/dev/null
! git merge-base --is-ancestor origin/release/app-rovo origin/main || exit 1
gh run list --branch v1.0.0 --limit 5 --json name,conclusion,createdAt
./scripts/landing-checks.sh
```

## Handoff → M4-GATE, M4-SUBMIT

Comment with the tag SHA, the Forge production version, the deploy run URL and time. From here on,
production is frozen: M4-GATE tests this exact version; M4-SUBMIT submits it.
