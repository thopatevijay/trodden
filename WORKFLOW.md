# Workflow

## Where state lives
| State | Where |
|---|---|
| Plan (source of truth for tickets) | `.github/plan/*.md`, `milestones.json`, `resources.json`, `prereqs.json` |
| Ticket ↔ issue numbers | `.github/plan/issue-map.json` |
| Work status, handoffs | GitHub issues and PRs (`thopatevijay/trodden`) |
| Per-ticket working memory | `.prp/<ID>.md` (gitignored; deleted after the handoff comment) |
| Kickoff decisions | `.kickoff-state.md` (gitignored), `docs/adr/` |
| Credential locations | `.dev-refs.md` (gitignored); values only in `.env` |

## Commands
- `/status`: zero-context status, the owner list and risks
- `/start <ID>`: one ticket end to end (prerequisites → PRP → implement → verify each AC → landing checks → design review for `frontend` → PR → backlog pass → merge → handoff)
- `/start-milestone <n>`: run `python3 scripts/waves.py <n>` first; a manager and one worktree worker per ticket, in parallel waves. A held or blocked ticket stops only its dependants. It ends with one owner list
- `/gate <n>`: the milestone gate from a clean state (fresh install on a clean site, migrations, sample). The last gate runs after `M4-CLEANUP`, from a clean clone. Then a non-blocking post-gate backlog sweep
- `/backlog`: log a finding to BL-01 with `**Owner ticket:**` and `**Status:**` lines

## Prerequisites rule
Every ticket lists `needs: [P-..]`. `/start` Phase 1 runs `python3 scripts/check-prereqs.py --ticket <ID>`. A missing prerequisite **holds** the ticket and is added to the owner list; it never waits silently.

## Design review
Every ticket labelled `frontend` passes the `ui-reviewer` agent against `docs/design/` before merge. The reviewer is never the builder. Screenshots go in `.review/` (gitignored).

## Shared resources
`resources.json` lists the resources tickets share:
- **DEPLOY** (exclusive): one production deploy at a time.
- **DEV_SITE** (exclusive): the single provisioned site's live state (sample project, installs).
  Every push to `main` redeploys development after CI (`deploy.yml`, ADR-0016), which overwrites the build a live run is testing. So while a session holds DEV_SITE for a live run, nothing merges to `main`; or the live worker compares its own `forge deploy` version with the newest row of `forge deploy list -e development` right before each live step and redeploys if they differ. Every live evidence file records the deployed app version (BL-01).
  **Lock it:** the holder sets `DEV_SITE_LOCK` when taking the site and deletes it when releasing it; while it is set, the automatic development deploy after a push to `main` is skipped and logged as a notice in the Actions UI (ADR-0016 amendment). Take: `gh variable set DEV_SITE_LOCK -R thopatevijay/trodden --body "<holder>: <ticket>"`. Release: `gh variable delete DEV_SITE_LOCK -R thopatevijay/trodden`. Check: `gh variable list -R thopatevijay/trodden`. Deliberate deploys (`forge deploy -e development`) still run, so the holder redeploys its own build as needed.
- **LLM** (budgeted): daily token cap.

`waves.py` never batches two tickets that claim the same exclusive resource.

## Hot files
The hot files listed in `CLAUDE.md` conflict between parallel tickets; coordinate before editing them.
- **Migrations** (`src/adapters/sql/migrations.ts`): IDs are contiguous `vNNN_<name>`, and each is pinned in `src/adapters/sql/__snapshots__/migrations.snap` as `<id> <sha256 of its SQL>` (`migrations.test.ts`). Parallel branches that each add a table pick the same next number, so whichever merges second fails the migration test. Fix it at merge time, before any deploy has applied it: rebase, renumber your new steps after main's last ID (a rename only, the SQL unchanged), and rename their snapshot lines to match (the hash stays, since it covers the SQL only). Never renumber or edit a migration that is on `main` (BL-01).

## Hard rules
- Landing chain: `./scripts/landing-checks.sh` (workers use `--fast`; the manager runs the full level)
- Never print or read secret values; never commit private paths
- Gates never defer features; a failing gate means fix, then re-run
- Production deploys freeze before 22 Dec 2026 (ADR-0009, ADR-0016)
- `forge logs` returns only the newest 20 lines unless given `-n`: every gate or evidence command that reads logs passes `-n 2000` (or more), or it under-reports (BL-01)
- The Devpost forum (`codegeist2026.devpost.com/forum_topics/*`) returns HTTP 403 to agent fetches: any step that needs a Devpost thread (organiser replies, the rule re-check in M4-01 / M4-SUBMIT, judge questions) is an **owner step**; agents read Atlassian Developer Community (Discourse) threads directly

## How a cold session resumes
1. `/status`
2. Read the last handoff comments on open issues
3. `python3 scripts/waves.py <current milestone>`
4. Continue with `/start-milestone <n>` or `/start <ID>`

## Keeping the backlog small
- Every ticket runs a best-effort backlog pass before merging (`/start` Phase 7b). It never blocks the merge.
- Every passed gate spawns a post-gate sweep worker (`/gate` step 8), with one PR. Owner decisions are asked, and the sweep never holds the next milestone.
