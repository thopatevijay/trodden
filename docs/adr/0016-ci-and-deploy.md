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
