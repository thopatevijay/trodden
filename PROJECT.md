# Trodden: project spec

Trodden is an Atlassian Forge app for Jira, built for **Codegeist 2026**. It turns how a team actually handles a recurring kind of work, proven by its own resolved Jira history, into an owner-approved, versioned procedure. Rovo agents and outside agents follow that procedure, and Trodden alerts the owner when practice drifts from it.

Research and the locked idea dossier live in `docs/research/RESEARCH.md` (private, gitignored).

## 1. Hard facts

| Item | Fact | Source |
|---|---|---|
| Organiser | Atlassian (sponsor), Devpost (administrator) | rules §2 |
| Submission deadline | **Tue 22 Dec 2026, 12:00 PT** (= Wed 23 Dec, 01:30 IST). Our target: submit by Tue 22 Dec, 18:00 IST | rules §1 |
| Judging | 5 Jan → 3 Feb 2027 PT; winners around 15 Feb 2027 | rules §1 |
| Category | **Apps for Business Teams** | owner decision (dossier) |
| Bonuses targeted | Best Agents (rovo:skill + action + agent); Best app with Atlassian MCP (rovo:mcp + skill.md); Best Teamwork Graph integration. Marketplace: owner decides by ~15 Dec | rules §4 |
| Prizes | per category: 1st $15k, 2nd $8k, 3rd $5k; bonuses 6 × $1.5k each; at most one grand prize + one bonus per entry | rules §8 |
| Rubric | 20% each: Technological Implementation · Design · Potential Impact · Innovation/Idea · Presentation; Stage One is pass/fail on theme fit + required APIs | rules §6 |
| Required artefacts | installation link ("Start sharing your app") + full setup instructions; public YouTube video < 5 min; text description; how it meets the main tech requirement; category + bonus write-ups; AI tools used (required form question) | rules §4, Devpost forum |
| Disqualifiers | not a Forge app integrating ≥ 1 Atlassian product; not installable via link; not working as shown in the video; not original or solely owned; developed with Atlassian/Devpost funding; video with unlicensed music or trademarks | rules §4 |
| Judges' sites | Rovo, Teamwork Graph API and Forge LLMs available (Devpost manager, forum thread 45901) | forum |
| AI-assisted development | allowed; disclose the tools in the form (forum thread 46113) | forum |
| Repo | no visibility or licence requirement | rules |
| Helpdesk | Devpost manager (forum/email); Atlassian Developer Community tag `codegeist-2026` | resources |

**Open questions for the organisers** (ticket M0-01):
- [ ] How will judges test rovo:mcp, given the Jira + Confluence install bug (forum thread 46161)?
  - Not asked (owner decision on #3). Fallback: the guide has the judge turn on Expose tools, then connect a client; BL-01 7655247149 (M2-11, M4-01).
- [ ] Does a Teamwork Graph app shared by installation link need an allowlist on judges' sites?
  - Not asked (owner decision on #3). Fallback: Teamwork Graph stays secondary, best effort with a "Not connected" state; BL-01 7655247381 (M0-06, M3-06).
- [ ] May an installed app create a sample project on judges' sites?
  - Not asked (owner decision on #3). Fallback: resumable seeding with Adopt for an existing project and manual steps in the guide; BL-01 7655247624 (M2-04).
- [ ] `app.rovo` metadata is required from 5 Jan 2027 but today's CLI rejects it. Is the version deployed before 22 Dec the one judged?
  - Not asked (owner decision on #3). M0-05 found CLI 16.1.0 accepts `app.rovo` and the repo validator rejects it (BL-01 7654904392). Fallback: freeze before 22 Dec plus the `release/app-rovo` branch; BL-01 7655247849 (M4-06).
- [ ] Does Teamwork Graph's "financial data" prohibition cover a *procedure* about refunds?
  - Not asked (owner decision on #3). Fallback: publish steps, teams and counts without amount thresholds, or skip publishing the sample; BL-01 7655248047 (M3-06).
- [ ] How are prizes paid outside the US?
  - Not asked (owner decision on #3). Fallback: the owner follows Devpost's winner verification if a prize is won; BL-01 7655248233 (M4-04).

## 2. Product

**Pain** (verified quotes; full evidence in the dossier):

| Pain | Evidence | Who suffers |
|---|---|---|
| Agents invent procedure steps | Rovo summaries contain "fabricated content — steps, commands, and details that do NOT appear on the actual Confluence page"; Rovo "does fall back to its pre-trained knowledge rather than just saying 'I don't know'" | teams handing work to agents |
| Hand-written agent procedures don't hold | a team spent "weeks" and is "unable to get it to work consistently" | agent builders |
| No source of truth | Rovo "can't automatically identify official sources of truth" | everyone reading docs |
| Written procedures rot | "at least half of them were out of date" | process owners, new joiners |
| The real procedure lives in the history | "hundreds of resolved service desk tickets…"; "isn't a written policy or guide for" | business-team leads |

The link from "know-how lives in old tickets" to *exception handling* specifically is an **inference**. No first-person user quote says it.

**Users:**
- **Process owner** (primary): e.g. a finance ops lead.
- **Team member / new joiner**.
- **Agent builder**: wires Rovo or an MCP client to Jira.
- **Auditor / manager**.

The site admin installs Trodden; the process owner champions it.

**Core journey:**
1. A project admin creates a procedure for a work type and assigns its owner.
2. The owner runs "Find the procedure". It shows a draft with steps, branches and exceptions, each with "n of N cases" evidence.
3. The owner pastes the current SOP and sees where it disagrees with practice.
4. The owner edits and approves v1.
5. Agents follow v1: Rovo action, skill and agent, MCP, `skill.md`, Teamwork Graph.
6. New resolved work is checked against v1.
7. Drift raises an alert.
8. The owner re-confirms, revises to v2, or marks it an exception.

**Demo storyboard** (≤ 4:00; the event allows < 5:00):

| Time | Scene |
|---|---|
| 0:00 | Pain: real quotes on screen. |
| 0:30 | **Before:** a stock Rovo agent improvises steps for a $720 enterprise refund (the narration says it is a stock agent). |
| 1:00 | "Find the procedure" on 50 sample cases. Click "9 of 9" to open the evidence. Paste the SOP to show two practised-but-unwritten steps and one written-but-never-practised step. |
| 1:50 | Approve v1. |
| 2:15 | **After:** Trodden's agent follows v1, names the finance-approval team and the legal check, and cites "v1, approved by…". The agent-read proof is the issue panel's line "agent read v1 at …", and only that line (no separate reads section on the versions screen; owner, 2026-12-17). An MCP client gets the same procedure; show `skill.md`. |
| 2:55 | **Guard:** a work type with no procedure gets "No approved procedure". |
| 3:10 | "Simulate new work" → six refunds skip the legal check → drift alert → revise to v2 → version history. |
| 3:40 | Generality, future vision, bonus modules on screen. |

**Success metrics:**
- **Discovery accuracy:** step precision/recall per noise level (CI eval; [ADR-0014](docs/adr/0014-evals.md)) and the offline pm4py cross-check.
- **Conformance rate:** shown in the product.
- **Drift:** seeded drift detected on the next check.
- **Owner effort:** time from "Find the procedure" to approved v1 on the sample, target < 5 min.

**Pillars:**

| Pillar | What it delivers | Criteria it serves |
|---|---|---|
| **Discover** | evidence per step | Technological Implementation, Innovation |
| **Own** | approval, versions, SOP comparison | Design, Impact |
| **Serve** | one procedure to every agent | Impact, bonuses |
| **Watch** | drift detection | Innovation, Impact |
| **Prove** | sample workspace, judges' guide, evals | Presentation, Technological Implementation |

## 3. Architecture

See [`docs/architecture.md`](docs/architecture.md) and the ADRs in [`docs/adr/`](docs/adr/).

## 4. Tech stack

Versions checked against npm on 2026-12-12. Recheck on the day each package is installed.

| Piece | Version | Why |
|---|---|---|
| Forge CLI | `@forge/cli` 16.1.0 | deploy, tunnel, install; needs Node ^22.23.4, ^24.22.1 or ≥ 26.12.1 |
| Runtime | `nodejs24.x` | matches local Node 24.22.1 |
| `@forge/api` | 8.6.0 | Jira REST as app or as user |
| `@forge/resolver` | 2.0.2 | Custom UI backend |
| `@forge/bridge` | 7.5.0 | Custom UI ↔ backend |
| `@forge/sql` | 4.0.12 | system of record |
| `@forge/kvs` | 2.1.4 | counters, settings, lease |
| `@forge/events` | 3.0.12 | queue consumers |
| `@forge/llm` | 1.1.1 | Claude Haiku 5.5 (forced tool call) |
| `@forge/teamwork-graph` | 5.4.2 | `graph:connector` document upsert |
| `@forge/manifest` | 13.10.0 | offline manifest validation in CI |
| UI | React 18 + Vite + Atlaskit (versions pinned in M0-07) | Custom UI |
| TypeScript | 5.9.3 (not 7.x) | the Forge bundler ships 5.9.2 |
| Tests | vitest 5.1.2 | domain unit tests + evals on fixtures |
| Secret scan | gitleaks 8.30.1 | CI + landing checks |

## 5. Services and spend

| Service | Buy? | Why | Cost |
|---|---|---|---|
| Atlassian developer account + provisioned Rovo site (`forge site provision`) | free | the organiser's recommended dev site, 90 days | $0 |
| Forge hosting, SQL, KVS, queue | free allowance (verify in M0-00) | platform | $0 expected |
| Forge LLM (Haiku 5.5) | pay-per-use, billed to the developer on every site | wording only, capped | ≈ $0.02 per discovery; budget ≤ $25 for build + judging |
| GitHub (private repo, Actions) | free | CI | $0 |
| YouTube | free | video | $0 |
| Marketplace vendor account | only if the bonus is chosen | listing | $0 |

The full budget is set in `M0-00` (`docs/budget.md`).

## 6. Data model

See [`docs/architecture.md` §5](docs/architecture.md#5-data-model-forge-sql).

## 7. Deliverables mapped to the rubric

| Criterion | Deliverables |
|---|---|
| Technological Implementation | working install via link; the core loop on any work type with enough history; sample workspace; evals in CI; judges' guide with expected numbers |
| Design | Custom UI built to `docs/design/` (ux-designer specs); empty, loading and error states; every frontend ticket passes `ui-reviewer` |
| Potential Impact | README problem section with verified quotes; named audience; conformance rate |
| Innovation | evidence per step + owner approval + versions + drift + served to every agent; prior-art comparison in the README |
| Presentation | video per the storyboard; README; Devpost text and bonus write-ups |

## 8. Milestones

| Milestone | Due (IST) | Gate |
|---|---|---|
| M0 · Recon & Bootstrap | Sun 13 Dec | `check-prereqs.py`, spikes recorded, CI green, dev deploy |
| M1 · Walking Skeleton | Mon 14 Dec | thin slice deployed to production |
| M2 · Core Loop | Thu 17 Dec | storyboard scenes 1:00–2:55 run for real on a clean dev site |
| M3 · Watch & Trust | Sat 19 Dec | full storyboard runs for real |
| M4 · Submission | Mon 21 Dec (gate); submit Tue 22 Dec by 18:00 IST | clean-clone gate after cleanup |

Tickets: `.github/plan/` (GitHub issues). Capacity: about 200 worker-hours, about 21 a day.

## 9. What this does not do

- It does not enforce or edit Jira workflows.
- It does not cover JSM internal IT/HR support (Request Resolver's territory).
- It does not draft knowledge-base articles, test agent answers, or rate individual people.
- It does not keep decision memory or provide generic best-practice skills.
- It does not execute the steps itself; agents do.
- Discovery needs ≥ 30 resolved items and ≥ 3 distinct activities.
- Sample data has seed-time timestamps, so durations are hidden for sample data.
- Teamwork Graph publication is best effort, and depends on an admin creating the connection.

### 9.1 Data policy

**Real:**
- Jira REST data on the installing site.
- Forge platform services.
- Claude via Forge LLM.
- Permission rules and the Teamwork Graph API.

**Synthetic:**
- The sample workspace: a fictional "Refund over policy limit" process, with fictional amounts and accounts, and teams instead of people. No personal data is used.

**Upgrade path:** point Trodden at a real project's work type. Nothing leaves the site.

**No mocks in the product path.** There is no "demo mode": the sample is real Jira data created on the site. Tests replay recorded real responses from the M0 spikes (`fixtures/`).

## 10. Risk register

| Risk | Impact | Mitigation |
|---|---|---|
| Sample statuses and fields can't be created on judges' sites | hero screen fails | M0-02 spike; Plan B "Stage" field |
| Rovo agent doesn't call the action | demo depends on luck | strict instructions, conversation starters, ≥ 20-run trajectory eval, audit line in the issue panel |
| `app.rovo` required from 5 Jan; CLI rejects it today | can't hotfix during judging | freeze before 22 Dec; branch ready; organiser question |
| rovo:mcp bug, or MCP not exposed by the admin | MCP bonus not demonstrable | Jira-only install; guide steps; action and skill work regardless |
| Teamwork Graph connection, indexing or permissions | bonus path fails | secondary in the guide; "Not connected" state; principals ADR |
| Jira points limit | discovery throttled | M0-03 measurement; lease; requeue |
| LLM billing, cost or moderation | labels missing | deterministic fallback; cap; billing verified in M0-00 |
| Agent safety screening blocks deployment | Agents bonus lost | deploy the agent in M0-05 to clear screening early |
| Forge Preview modules change | breakage | pinned versions; re-test each CLI release |
| Distillation quality on real, noisy data | weak trust | evidence on every step; noise evals; "not enough signal" state |

## 11. Future vision

- **Next 3 months:**
  - many procedures per project
  - Confluence SOP sync, once bug 103670 is fixed
  - Slack and Teams surfacing through MCP clients
  - a Marketplace free tier
- **6–12 months:**
  - procedures become the policy layer for assignable agents: an agent receives the approved procedure when assigned an item and reports its step
  - an organisation-wide procedure library
  - multi-owner approvals
  - regional variants as branches
- **Long term:** the company's verified operating manual, built from behaviour and kept current by drift detection. YC calls this the "Company Brain". It lives inside the tools teams already use and is readable by every agent through open formats.

## 12. Conventions

- **Branches:** `ticket/<ID>-<slug>`. One PR per ticket; squash-merge.
- **Commits:** conventional commits (`feat:`, `fix:`, `chore:`, `docs:`, `test:`). Small and frequent.
- **No Claude co-author line in commits** (the owner's convention).
- **Git identity:** `thopatevijay <thopatevijay@gmail.com>`, set locally in this repo.
- **GitHub:** `gh` CLI. Repo `thopatevijay/trodden`, private until the owner says otherwise.
