# 0016. CI on every PR; owner-approved deploys; freeze before 22 Dec

Status: accepted (2026-12-12, /kickoff Approval 2)

## Context

Feedback-loop budgets; judges install the production environment; the `app.rovo` change takes effect on 5 Jan 2027.

## Decision

GitHub Actions runs lint, typecheck, vitest with evals on fixtures, manifest validation with the bundled `@forge/manifest`, gitleaks, axe and the UI build, with a lockfile-keyed cache. `forge deploy -e production` runs from a workflow that needs the owner's approval. Development deploys are a standing approval. Production deploys freeze before 22 Dec; the version under test is recorded in the judges' guide.

## Alternatives rejected

Manual deploys only.

## Consequences

Forge credentials live in GitHub Actions secrets, never in the repo.

## Amendment (2026-12-14): `DEV_SITE_LOCK` pauses the automatic development deploy

**Context.** `deploy.yml` deploys development automatically after CI passes on every push to `main`. There is one provisioned dev site, so each merge overwrote the build another session was testing in a live run. It happened twice on 2026-12-14 (BL-01 7689308514, root cause in 7689451812). The build workflow's DEV_SITE rule was a process rule only, and nothing enforced it.

**Decision.** A repository variable `DEV_SITE_LOCK` gates the automatic deploy:

- **Value:** the holder and the reason, for example `M3-05: live drift check`. Set (non-empty) means the site is held. Empty or unset means deploys run as before.
- **Effect:** while it is set, the `development` job on the `workflow_run` path (CI green on a push to `main`) is skipped. A separate `development-locked` job prints a `::notice::` with the lock value, so the skip shows in the Actions UI. The merge itself is not blocked, only the redeploy.
- **Who sets and clears it:** the session that takes DEV_SITE for a live run sets it when it takes the site and deletes it when it releases the site. The owner may clear a stale lock.
  - take: `gh variable set DEV_SITE_LOCK -R thopatevijay/trodden --body "<holder>: <ticket/reason>"`
  - release: `gh variable delete DEV_SITE_LOCK -R thopatevijay/trodden`
  - check: `gh variable list -R thopatevijay/trodden`
- **Deliberate deploys still run.** The lock only stops the *automatic* deploy. A deliberate development deploy (the holder's own `forge deploy -e development` under standing approval 2, or a manually dispatched development deploy if one is added to `deploy.yml`) is not gated. `deploy.yml`'s `workflow_dispatch` currently offers only staging and production.
- **Staging and production are unaffected.** Their jobs, the freeze guard, concurrency and secrets do not change.

**Consequences.** While the lock is held, `main` moves ahead of the deployed development build. The holder releases the lock when done. The next push to `main` after that deploys the latest code; to catch up without a push, run `forge deploy -e development` (standing approval 2). A forgotten lock silently stops auto deploys: each skipped run leaves a notice in the Actions UI, and the owner can clear it.
