# M1-03 walking skeleton: live evidence

Recorded on 2026-12-12 on the dev site (one Rovo-enabled developer site), project **TRODJR** (id 10214, work type Task 10002, 60 resolved issues seeded by M0-03). No LLM was used; the draft labels are Jira status names resolved when read.

## Production

| Item | Value |
|---|---|
| Deploy workflow run | `deploy.yml` run 48998345137: production job **success**. Dispatched by the owner account from `main` at `c75ef5a`, `confirm=c75ef5a`, `approve_major=true` |
| Production app version | **3.0.0**, a major version for the `report:personal-data` scope M3-07 added (1 approval acknowledged) |
| Installation | production environment installed in Jira on the dev site. Development stays installed alongside, on its own environment and storage |
| Run ID | `0614079e-ead6-453b-96e3-de01be9db205` |
| Work type | TRODJR · Task (10002) |
| Cases collected | **60** resolved issues: search/jql in 1 page, changelog bulkfetch, status changes only |
| Run duration | **820 ms** for the collect consumer, from the log line `{"event":"collect","outcome":"drafted","cases":60,"steps":4,"ms":820}` |
| Draft | 4 steps, each **60 of 60 cases** (Backlog → Selected for Development → In Progress → Done), and 6 transitions with case counts (60, 60, 60, 36, 30, 6) |
| Migrations | lazy on first use (ADR-0023). The `avi:forge:installed:app` trigger then logged `{"event":"migrations","state":"ready","applied":[]}`: nothing was left to apply |

![Draft rendered in production](../screenshots/m1-03-draft.png)

## Development

| Item | Value |
|---|---|
| Versions | 4.13.0 → 5.1.0 (5.x after rebasing on M3-07's scope change) |
| Drafted run | `f6452d58-260b-4ed7-b256-f743e7529332`: 60 cases, 4 steps, 928 ms |
| Failure path | `c30c414d-5b6e-4c27-ad6b-8719494bbe75` (Story): `no_resolved_items` after 367 ms. The page shows the failed state with "Try again" and the run ID |

## Notes
- Starting discovery needs a project admin **or** a Jira admin (ADR-0011 amendment, owner decision on #15). The dev-site account is a Jira admin without ADMINISTER_PROJECTS on TRODJR.
- Production deploys run only from `main` (`scripts/deploy-guard.sh`), so this evidence landed after the code PR (#75) merged (BL-01 7655543695).
- Durations are from the dev site's real issues. They are not quoted in any product UI.
