---
title: "M0-00 · Prerequisites and budget: every service, key, registration, tool and cost, before any build"
milestone: "M0 · Recon & Bootstrap"
labels: ["recon", "meta", "blocker-risk", "critical", "owner"]
blocked_by: []
estimate: "2h"
resources: []
needs: ["P-05", "P-07", "P-24", "P-25"]
---

## Context

`/start-milestone` is meant to run for hours without the owner. It fails when a worker reaches a
step that needs something only the owner can provide (an API key in `.env`, a console toggle, an
OAuth scope, a paid plan) and waits there unseen. This ticket finds **every** such dependency up
front, so the owner can provide them in one sitting and every later ticket can check its own
prerequisites in its first minute (`/start` Phase 1, `scripts/waves.py` holds).

This ticket **gathers and decides**. It installs, enables, registers and buys nothing.

## Scope

Read **every ticket in `.github/plan/`** plus `PROJECT.md` (stack, services and spend) and inventory:

1. **Cloud services and APIs** per ticket, with region or plan constraints
2. **Accounts and registrations** (cloud project, billing, third-party platforms, video hosting,
   social accounts, the hackathon dashboard), and their approval lead times
3. **Credentials and where each lives**: local auth, OAuth scopes (e.g. `gh` needs `workflow` to
   push `.github/workflows/`), service accounts, secrets (Secret Manager name + `.env` key name).
   Who creates each, and how. **Never record a value**
4. **Console-only steps** no CLI can do, with the exact console path
5. **Local tools** with minimum versions (runtimes, Docker daemon, cloud CLI, IaC CLI, emulators and
   their runtime needs such as Java, secret scanner, media tools for the video gate, browsers)
6. **Purchases and subscriptions**: buy / don't buy, and why
7. **Running costs**: per service at our scale, for development **and** for the judging window
   (always-on instances, model spend for evals, storage, logging/tracing). Free-tier and credit
   status and expiry. If a host's free tier does not fit, say what the paid tier costs
8. **Owner decisions** needed before the build (budget ceiling, always-on during judging, insurance
   registrations for fallbacks)
9. **Standing approvals**: every routine owner action the plan will hit repeatedly (merging green
   PRs, test-network or preview deploys, catalog or store publishes, approval merges). The owner pre-approves or
   declines each class once; approved classes become allow rules in `.claude/settings.json` and a
   list in `CLAUDE.md`, so the build never pauses on them. Declined ones stay on the owner list,
   batched one sitting per milestone batch

Make it enforceable:

- `.github/plan/prereqs.json` (the source; shape documented in `scripts/check-prereqs.py`), each
  item with a `verify` command that proves presence **without printing a value**
- `docs/PREREQS.md` rendered from it: `python3 scripts/check-prereqs.py --render`
- `docs/budget.md`: cost table, assumptions, development total, judging-window total, the ceiling
  the owner approves, and the budget alerts that enforce it
- `needs: [P-..]` frontmatter on **every** ticket (empty list allowed), then re-sync issues
- An **owner checklist** comment on this issue: everything only the owner can do, in dependency
  order, groupable into one sitting

## Known so far

From the /kickoff machine and account check (2026-12-12):

| Item | State | Shown by |
|---|---|---|
| Node 24.22.1, npm 11.19.1 | present (Forge CLI 16.1.0 needs Node ^24.22.1 ✓) | `node --version` |
| **Forge CLI** | **missing**; install `npm i -g @forge/cli@16.1.0` (owner) | `command -v forge` |
| Atlassian API token + `forge login` | not configured; owner creates the token at id.atlassian.com → Security → API tokens | — |
| Rovo-enabled dev site | not provisioned; owner runs `forge site provision` (one per account, 90 days). The organiser says to use this, not a Cloud trial (Devpost update 48255) | — |
| `gh` | logged in as thopatevijay; scopes `gist, read:org, repo, workflow` ✓ | `gh auth status` |
| gitleaks 8.30.1, ffmpeg 9.0.2, jq 1.8.2, python3 3.15.2 | present | `--version` |
| Docker | installed; daemon not reachable from the sandbox. **Not needed** (Forge hosts everything) | `docker info` |
| Forge LLM billing | **unverified**: "charged to the developer of the Forge app", no free quota; confirm whether billing must be set up in the developer console before first call | notes/kickoff-b3-forge.md |
| Devpost registration | owner; unknown | — |
| YouTube channel (public video) | owner; unknown | — |
| GitHub Actions secrets `FORGE_EMAIL`, `FORGE_API_TOKEN` | needed by the deploy workflow (M0-08); owner adds them | — |
| Teamwork Graph connection | owner (site admin) creates it under Connections after M3-06 deploys | — |
| rovo:mcp exposure | owner (site admin) exposes the app's MCP tools per installation | — |
| MCP client (e.g. Claude Desktop) OAuth login | owner, for the demo (M2-11, M4-03) | — |
| Marketplace bonus | owner decision by ~15 Dec; if yes, vendor account + separate app ID copy (M4-05) | — |
| Budget | LLM ≈ $0.02 per discovery (Haiku 5.5); proposed ceiling ≤ $25 for build + judging | ADR-0017 |

**Standing approvals to propose** (the owner confirms each class; approved ones become allow rules in `.claude/settings.json` and a list in `CLAUDE.md`):
1. Merge PRs whose CI is green and whose ticket ACs are verified
2. `forge deploy -e development` and `forge install --upgrade` on the dev site
3. Production deploys through the deploy workflow until the 22 Dec freeze
4. Seed / reset / remove the sample workspace on the dev site
5. Run evals that spend live LLM tokens within the daily cap

## Out of scope

- Doing any of the owner's actions, installing tools, enabling services
- Changing any ticket's scope (only add `needs:`); a ticket that looks wrong goes to BL-01

## Acceptance Criteria

- [ ] Every ticket file read; each prerequisite lists the tickets that need it
- [ ] Every credential says where it lives and contains **no value**
- [ ] Every console-only step has an exact console path
- [ ] `docs/budget.md` has development and judging-window totals with assumptions, and the
      purchases decision
- [ ] `check-prereqs.py` runs every item, exits non-zero while a required item is missing, and
      prints no secret (run with a canary value set and grep the output for it)
- [ ] Every ticket has a `needs:` field; issues re-synced
- [ ] Owner checklist comment posted
- [ ] Standing approvals decided by the owner, recorded on this issue, and the approved classes
      present as allow rules in `.claude/settings.json`

## Deliverables

- `.github/plan/prereqs.json`, `docs/PREREQS.md`, `docs/budget.md`
- `needs:` frontmatter on every `.github/plan/*.md`

## Validation Gate

```bash
python3 scripts/check-prereqs.py --render; echo "exit $?"   # non-zero until the owner finishes
python3 scripts/check-prereqs.py --json | jq 'length'
grep -L '^needs:' .github/plan/*.md | wc -l                  # expect 0
CANARY_SECRET=canary-value-123 python3 scripts/check-prereqs.py 2>&1 | grep -c canary-value-123   # expect 0
./scripts/check-no-secrets.sh
```

## Handoff → every ticket with a non-empty `needs:`, and the M0 gate

Comment: the owner checklist, the approved budget ceiling, and which `P-` ids each downstream ticket
needs. Post on the M0 gate that its validation must include `python3 scripts/check-prereqs.py`.
