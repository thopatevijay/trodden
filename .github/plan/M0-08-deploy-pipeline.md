---
title: "M0-08 · Deploy pipeline: Forge register and environments, deploy workflow with owner-approved production, installation link, migrationRunner on lifecycle"
milestone: "M0 · Recon & Bootstrap"
labels: ["infra", "critical"]
blocked_by: ["M0-00", "M0-07"]
estimate: "3h"
resources: ["DEPLOY"]
needs: ["P-01", "P-02", "P-05", "P-07", "P-08", "P-10", "P-11", "P-12", "P-19", "P-20", "P-21", "P-25"]
---

## Context

Judges install the **production** environment by installation link; a production build that is
half-deployed or deployed by accident is a disqualifier ("not working as shown in the video"). So
production deploys run only from a workflow that needs the owner's approval, development deploys are
a standing approval, and production freezes before 22 Dec
([ADR-0016](../../docs/adr/0016-ci-and-deploy.md), [ADR-0009](../../docs/adr/0009-agent-surfaces.md)).
Migrations must run before any resolver touches SQL, so `migrationRunner.run()` is called from the
install/upgrade lifecycle trigger and lazily on first use
([ADR-0023](../../docs/adr/0023-migrations-on-lifecycle.md)). M1-01 adds the real schema to the runner
this ticket wires up; M1-03 deploys the walking skeleton to production through this workflow.

## Scope

1. **Register**: `forge register` the app as "Trodden" from the repo root (owner logged in, or
   `FORGE_EMAIL`/`FORGE_API_TOKEN` in the environment). This rewrites `app.id` in `manifest.yml`. Record
   the app ID and the developer-console URL in `.dev-refs.md` (gitignored), never in a tracked file
   other than the manifest.
2. **Environments**: use Forge's `development`, `staging` and `production`. `forge environments list`
   output (scrubbed) goes in `docs/recon/deploy/`. Development is installed on `FORGE_DEV_SITE`.
3. **Lifecycle + migrations** (code under the M0-07 layout):
   - `src/adapters/sql/migrations.ts`: an ordered list of `{ id, sql }` applied with
     `migrationRunner.enqueue(id, sql)` then `.run()`; one bootstrap migration `v000_app_meta`
     (`CREATE TABLE IF NOT EXISTS app_meta (k VARCHAR(64) PRIMARY KEY, v VARCHAR(255))`), so the
     runner is proven before M1-01 adds schema v1. Migration IDs are append-only, never edited.
   - `src/adapters/sql/ensureMigrated.ts`: runs the runner once per invocation (module-level promise
     cache), for the lazy path ADR-0023 requires; exported for resolvers to await first.
   - `src/handlers/lifecycle.ts`: handler for the Forge app lifecycle events (installed and upgraded;
     verify the exact event names in the Forge lifecycle docs on the day); calls the runner and logs
     one JSON line `{"event":"migrations","applied":[…],"ms":…}`.
   - `manifest.yml`: the `trigger` module for those events → the lifecycle function.
   - `src/adapters/sql/migrations.test.ts`: the list is ordered, IDs unique, no ID edited (compares
     against a committed list of IDs), with `@forge/sql` mocked.
4. **Deploy workflow** `.github/workflows/deploy.yml`:
   - `push` to `main` (after CI passes, via `workflow_run` on the CI workflow or a `needs` chain):
     `forge deploy -e development --non-interactive`, then
     `forge install --upgrade --non-interactive --site "$FORGE_DEV_SITE" --product jira -e development`
     (the site from a repository secret or variable of the same name).
   - `workflow_dispatch` with input `environment` (`staging` | `production`). The production job runs
     in a GitHub **environment `production` with the owner as required reviewer**. If the repository's
     plan does not offer required reviewers on a private repo, fall back to: the job runs only when
     `github.actor` is the owner **and** a `confirm` input equals the short SHA being deployed; record
     which mechanism is in force in the evidence file.
   - A **freeze guard** step: if the repository variable `DEPLOY_FREEZE` is set to `on`, the production
     job fails with a clear message (M4-06 turns it on).
   - `concurrency: forge-deploy-${{ inputs.environment || 'development' }}`, no cancel-in-progress.
   - Uses `FORGE_EMAIL` and `FORGE_API_TOKEN` from GitHub Actions secrets (owner adds them, M0-00);
     `FORGE_DISABLE_ANALYTICS=1`; `@forge/cli` pinned to the §4 version; Node from `.nvmrc`.
   - Builds the UI before deploying.
5. **First deploys**: development through the workflow; **production once**, approved by the owner,
   so the installation link exists.
6. **Installation link**: in the developer console → the app → Distribution → "Start sharing your
   app" (production only), fill the sharing form (no `licensing` in the manifest), copy the link into
   `.dev-refs.md`. Verify the link opens the install screen in a logged-out-of-admin browser profile
   (screenshot in `docs/recon/deploy/`). The full judge-style install from the link is proven in M4-01.
7. **Measure** deploy + `install --upgrade` time (budget ≤ 3 min) from three workflow runs and add the
   row to `docs/evidence/feedback-loops.md`.

## Out of scope

- Schema v1 tables (M1-01)
- Product modules (M1-03 onwards)
- Release v1.0 and turning the freeze on (M4-06); Marketplace copy (M4-05)

## Acceptance Criteria

- [ ] `manifest.yml` has the real `app.id`; `node scripts/validate-manifest.mjs` passes
- [ ] A push to `main` deploys development and upgrades the dev-site install, green in Actions
- [ ] A production run waits for the owner's approval (screenshot of the pending approval or the
      fallback's refusal for a non-owner), and one approved production deploy succeeded
- [ ] With `DEPLOY_FREEZE=on`, a production dispatch fails at the guard step (proved once, then unset)
- [ ] After a fresh `forge install` on the dev site, `forge logs -e development` shows the
      `"event":"migrations"` line with `v000_app_meta` applied; an upgrade run shows `applied: []`
- [ ] `ensureMigrated` and the migration list are unit-tested (`npx vitest run src/adapters/sql`)
- [ ] The installation link is recorded in `.dev-refs.md` and opens the install screen
- [ ] Deploy + reinstall time recorded in `docs/evidence/feedback-loops.md`; within 3 min or a BL-01 entry
- [ ] No Forge credential in any tracked file; `./scripts/check-no-secrets.sh` passes

## Deliverables

- `manifest.yml` (app ID, lifecycle trigger)
- `src/adapters/sql/migrations.ts`, `src/adapters/sql/ensureMigrated.ts`, `src/adapters/sql/migrations.test.ts`
- `src/handlers/lifecycle.ts`
- `.github/workflows/deploy.yml`
- `docs/evidence/feedback-loops.md` (deploy row)
- `.dev-refs.md` (app ID, console URL, installation link; gitignored)

## Validation Gate

```bash
set -euo pipefail
python3 scripts/check-prereqs.py --ticket M0-08
node scripts/validate-manifest.mjs
if grep -q '00000000-0000-0000-0000-000000000000' manifest.yml; then echo "forbidden match above"; exit 1; fi
npx vitest run src/adapters/sql
npm run typecheck && npm run lint
forge deploy -e development --non-interactive
forge install --upgrade --non-interactive --site "$FORGE_DEV_SITE" --product jira -e development
forge logs -e development --since 10m | grep -q '"event":"migrations"'
gh run list --workflow deploy.yml --limit 5 --json conclusion,event | jq -e 'any(.conclusion == "success")'
grep -q 'environment: production' .github/workflows/deploy.yml || grep -q 'confirm' .github/workflows/deploy.yml
grep -q 'DEPLOY_FREEZE' .github/workflows/deploy.yml
grep -q 'Deploy + reinstall' docs/evidence/feedback-loops.md
grep -qi 'installation link' .dev-refs.md
./scripts/check-no-secrets.sh
```

(`FORGE_DEV_SITE` comes from `.env` loaded by the worker's shell per M0-00's instructions; it is never
echoed.)

## Handoff

- **M1-01** needs the migration list file and the append-only rule for migration IDs.
- **M1-03** needs the production workflow (it deploys the walking skeleton to production) and the
  `ensureMigrated` helper for its first resolver.
- **M0-GATE** needs the fresh-install migration proof steps.
- **M4-01** needs the installation link; **M4-06** needs the `DEPLOY_FREEZE` variable and the release
  path; **M4-05** needs to know the app ID it must *not* reuse.
- Comment on this issue: which production-approval mechanism is in force, the deploy timing, and
  where the link is recorded (not the link itself if the repo will go public).
