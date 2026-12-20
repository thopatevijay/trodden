# Trodden

**Trodden finds the procedure your team actually follows in its resolved Jira history, with a case count on every step. The owner approves it as a versioned procedure that Rovo agents, MCP clients and skill.md serve, and Trodden flags when new work stops following it.**

- **Install:** [installation link](<https://developer.atlassian.com/console/install/8811e08e-b4c6-47b8-8923-166d97e1d09a?signature=AYABeCRyHvH4RoEtpAPaWo8qKqUAAAADAAdhd3Mta21zAEthcm46YXdzOmttczp1cy13ZXN0LTI6NzA5NTg3ODM1MjQzOmtleS83MDVlZDY3MC1mNTdjLTQxYjUtOWY5Yi1lM2YyZGNjMTQ2ZTcAuAECAQB4CxqLTo9l4lqXuFjNim1xJM%2Bp%2F3TVP9xHS2BrU5DRRucBH0karYAEbg2dckiRx77iIgAAAH4wfAYJKoZIhvcNAQcGoG8wbQIBADBoBgkqhkiG9w0BBwEwHgYJYIZIAWUDBAEuMBEEDG8Y%2FmHyemlzy0H6RgIBEIA7IpgVDQtYSFXxC10F6Uc62mCXVGXzFT9s1vR42hLozpmymrdsp1id7skm7qVOWafSJu4B5HCt3T2imlcAB2F3cy1rbXMAS2Fybjphd3M6a21zOmV1LXdlc3QtMTo3MDk1ODc4MzUyNDM6a2V5LzQ2MzBjZTZiLTAwYzMtNGRlMi04NzdiLTYyN2UyMDYwZTVjYwC4AQICAHi9bVMAkme4qVQX1fQHo6ePw3H40A7cGfz7yrmSfBWMXgF5AJQyHTdhar7HaY%2F9IYGJAAAAfjB8BgkqhkiG9w0BBwagbzBtAgEAMGgGCSqGSIb3DQEHATAeBglghkgBZQMEAS4wEQQMfo%2FDkgBPxC1xExrjAgEQgDtUmMtQpDm5DrbTBVDQj3G02uSzfX0nYF9DZAqqF6O0tFABugnyx937pjwXDfj8T3Uaq2iv%2BZevq%2FI0XgAHYXdzLWttcwBLYXJuOmF3czprbXM6dXMtZWFzdC0xOjcwOTU4NzgzNTI0MzprZXkvNmMxMjBiYTAtNGNkNS00OTg1LWI4MmUtNDBhMDQ5NTJjYzU3ALgBAgIAeDYASx0XCjkny4iLV6vz%2BKtEGSGT6kdt0QRpkn6D%2FlVEAcPRvIp4wOLxkfaIahgw2EIAAAB%2BMHwGCSqGSIb3DQEHBqBvMG0CAQAwaAYJKoZIhvcNAQcBMB4GCWCGSAFlAwQBLjARBAwozAImCN%2F0hIswaAMCARCAO20yq8yIsFN6TCdFMSEWyVdhJkzkHQbgTmtlGLp6tGJIuD5QyHbQlsAsPulRqQ1EEpAsnbbQ%2FNUVJLN6AgAAAAAMAAAQAAAAAAAAAAAAAAAAAJShoD5KBOdeBxIMRkRYuVb%2F%2F%2F%2F%2FAAAAAQAAAAAAAAAAAAAAAQAAADIAPfrVzdt21Nb2SlMlbqbPS7emRGXtmLUuBMr7nGfSfgoXheJc4lQ1GXTU5pVNhiXAAnnDqT5GKQIN4byLshG6%2BJ4%3D&product=jira>) (Jira, Rovo-enabled site)
- **Video:** https://youtu.be/EtNKTFAAqbg (3:54 demo) · [39 s promo](media/promo/trodden-promo.mp4)
- **Judges' guide:** [`JUDGES.md`](JUDGES.md), the guided path (allow about 25 minutes) with the numbers you should see

Atlassian Forge app for Jira · Codegeist 2026, Apps for Business Teams · bonus modules: Rovo agent, skill and action; Atlassian MCP with `skill.md`; Teamwork Graph.

## Problem

Agents now do part of a team's work, and they need a procedure. Today they either make one up or follow a written one that is out of date. The procedure teams really follow is in their resolved work.

| Pain | What people say (verified quote, linked) | Who suffers |
|---|---|---|
| Agents invent procedure steps | Rovo summaries of a runbook contain "fabricated content — steps, commands, and details that do NOT appear on the actual Confluence page" ([Atlassian Community](https://community.atlassian.com/forums/Rovo-questions/Rovo-Agent-hallucinating-runbook-summaries-fabricates-steps-not/qaq-p/3246298)); Rovo "does fall back to its pre-trained knowledge rather than just saying 'I don't know'" ([Atlassian Community](https://community.atlassian.com/forums/Jira-questions/Rovo-Chat-lacks-consistent-guardrails-falls-back-to-general-LLM/qaq-p/3271115)) | teams handing work to agents |
| Hand-written agent procedures don't hold | a team spent "weeks" on a multi-step agent and is "unable to get it to work consistently" ([Atlassian Community](https://community.atlassian.com/forums/discussion/3272650/what-is-missing-from-my-agent-to-get-it-to-work-properly)) | agent builders |
| No source of truth | Rovo "can't automatically identify official sources of truth" ([Atlassian Community](https://community.atlassian.com/forums/Rovo-questions/How-does-Rovo-handle-conflicting-or-incomplete-information/qaa-p/3268873)) | everyone reading docs |
| Written procedures rot | "at least half of them were out of date" ([Hacker News](https://news.ycombinator.com/item?id=31979242)) | process owners, new joiners |
| The real procedure lives in the history | "We have hundreds of resolved service desk tickets…" ([Atlassian Community](https://community.atlassian.com/forums/Jira-Service-Management/How-to-build-knowledge-base-articles-from-Servicedesk-issues/qaq-p/3112004)); "much can happen that there isn't a written policy or guide for" ([Atlassian Community](https://community.atlassian.com/forums/discussion/2859016/oh-ms-smith-left-the-company-last-month-didnt-you-know)) | business-team leads |

**Who suffers today:**
- the **process owner** (for example a finance operations lead), who answers for a procedure nobody can show is followed
- the **new joiner**, who learns the real steps by asking around
- the **agent builder**, who wires Rovo or an MCP client to Jira and writes the procedure into a prompt by hand
- the **auditor or manager**, who can't see whether practice still matches what was approved

The step from "know-how lives in old tickets" to "*exception handling* lives in old tickets" is our **inference**. No first-person quote above says it.

## Solution

Trodden learns the procedure from what the team did, not from what someone wrote down. Every step, branch and count comes from the Jira event log, so each one shows "n of N cases" and opens to the cases behind it. An owner approves the result as a version. Rovo agents, MCP clients and skill.md serve that version, and new resolved work is checked against it.

**The journey, in eight steps:**

1. A project admin creates a procedure for a work type and assigns its owner.
2. The owner runs **Find the procedure**. The draft shows steps, branches and exceptions, each with "n of N cases".
3. The owner pastes the current SOP and sees where it disagrees with practice: steps practised but not written, and steps written but never practised.
4. The owner edits the wording and approves **v1**.
5. Agents follow v1: the Rovo action, skill and agent, the MCP tools, `skill.md` and Teamwork Graph.
6. New resolved work is checked against v1.
7. Drift raises an alert when the same change keeps appearing.
8. The owner reconfirms v1, revises to **v2**, or marks the cases as an exception.

**What is new:** the procedure is *distilled from resolved history with evidence counts*, *approved by an owner*, *served to Rovo agents, MCP clients and skill.md* from one version, and *watched for drift*. The LLM (Claude through Forge LLM) writes step wording and proposes SOP-sentence matches that the owner confirms. It never decides a step, a branch or a count ([ADR-0008](docs/adr/0008-llm-for-wording-only.md)).

![The draft: every step and branch with its case count, and the SOP comparison panel](docs/screenshots/readme-1-draft-evidence.png)

## Why now

Rovo agents, the Atlassian MCP server (`rovo:mcp`) and the Teamwork Graph give an approved procedure somewhere to go. Trodden renders one approved version through one domain function to five surfaces ([ADR-0009](docs/adr/0009-agent-surfaces.md)):

1. the `get-approved-procedure` Rovo action and the Rovo skill that tells an agent to fetch, follow and cite it
2. Trodden's read-only Rovo agent
3. MCP tools for outside clients (`list-procedures`, `get-approved-procedure`, `check-case`)
4. a downloadable `skill.md`
5. a Teamwork Graph document, so Rovo Search finds the procedure

Without an approved procedure, an agent improvises. On the sample case, the stock Rovo agent found no written refund procedure and listed the workflow statuses instead; Trodden's agent listed the approved steps and cited v1 ([`docs/evidence/m3-gate.md`](docs/evidence/m3-gate.md)).

## Prior art

| | Evidence per step | Owner-approved, versioned | Served to agents | Drift-watched |
|---|---|---|---|---|
| Written SOP pages (Confluence, wikis) | no: what someone wrote | sometimes (page history) | only as text an agent may or may not find | no |
| Process-mining tools (Celonis, pm4py and similar) | yes: discovered from event logs | no: an analyst's model, not an approved procedure | no | conformance reports for analysts |
| Hand-written agent instructions (prompts, skills) | no | no | yes, one agent at a time | no |
| **Trodden** | **yes: "n of N cases" on every step and branch** | **yes: v1, v2… with the approver and the diff** | **yes: one version, five surfaces** | **yes: alerts when practice changes** |

## Architecture

One Forge app installed into Jira only, a modular monolith ([ADR-0001](docs/adr/0001-forge-modular-monolith.md)). Full design: [`docs/architecture.md`](docs/architecture.md).

```
  Atlassian Cloud site — trust boundary: Atlassian-hosted, Runs on Atlassian, no egress
 ┌──────────────────────────────────────────────────────────────────────────────────┐
 │ Jira UI ─ Custom UI (project page · issue panel · admin) ─bridge─► resolvers 25s  │
 │ Rovo Chat ─► rovo:agent ─► action get-approved-procedure (asUser) ─┐             │
 │ MCP clients ─OAuth 2.1─► mcp.atlassian.com/forge/<appId> ─► rovo:mcp ┤             │
 │                                                                     ▼             │
 │   handlers ─► domain (pure: mine · rules · replay · render) ◄─ adapters ─► SQL    │
 │                                                                 └──► KVS          │
 │ issue events ─► trigger ─► queue ─► consumers ≤900s:                               │
 │ hourly reconciler ──────┘   collect · mine · label · seed · check · publish        │
 │                                   ├─► Jira REST (search/jql, changelog bulkfetch)  │
 │                                   ├─► Forge LLM (Haiku 5.5, capped)                │
 │                                   └─► Teamwork Graph (document upsert, principals)  │
 └──────────────────────────────────────────────────────────────────────────────────┘
```

**Trust boundary.** All code and data stay on Atlassian's platform ("Runs on Atlassian"). The app makes no outbound calls outside Atlassian: Jira REST, Forge SQL and KVS, Forge LLM and the Teamwork Graph API only.

**Key decisions:**
- **Jira only.** No Confluence scopes; the SOP is pasted or uploaded as text ([ADR-0002](docs/adr/0002-jira-only-install.md)).
- **Forge SQL, append-only.** No multi-statement transactions, so consistency comes from append-only rows and unique keys ([ADR-0003](docs/adr/0003-forge-sql-system-of-record.md), [ADR-0004](docs/adr/0004-append-only-consistency.md)).
- **Async pipeline.** Discovery, conformance and publication run in chained queue consumers that carry only IDs and are idempotent; an hourly reconciler catches missed events ([ADR-0005](docs/adr/0005-async-pipeline.md), [ADR-0006](docs/adr/0006-idempotency-keys.md)).
- **LLM for wording only.** Structure and counts come from the event log ([ADR-0007](docs/adr/0007-discovery-algorithm.md), [ADR-0008](docs/adr/0008-llm-for-wording-only.md)). All Jira and user text is untrusted data, never instructions ([ADR-0012](docs/adr/0012-untrusted-text.md)).
- **Read-only agent, caps and kill switch.** The agent can only read; the owner's approval is the human gate; every agent read is audited and shown on the issue panel; a daily token cap and an admin kill switch for LLM calls and agent and MCP responses ([ADR-0013](docs/adr/0013-agent-governance.md)).
- **Authorization on every surface.** Every read checks the user's Browse permission on the project; no access reads as "not found" ([ADR-0011](docs/adr/0011-authorization.md)).
- **Teamwork Graph principals.** A published procedure is visible to the same groups and project roles that can browse the project; if that can't be mirrored, it isn't published and the reason is shown ([ADR-0025](docs/adr/0025-teamwork-graph-principals.md)).
- **Stable IDs.** Steps are keyed by status or field ID, procedures by project and work type ID, never by names ([ADR-0024](docs/adr/0024-stable-ids.md)).

## Evidence

Every number below links to the file that measured it.

**Discovery accuracy, per noise level** ([`docs/evidence/discovery-eval.md`](docs/evidence/discovery-eval.md)). Four synthetic procedures, 10 seeds each, five noise kinds (skip, reorder, stand-up batch, mislabel, rework) applied per event at the level's rate. Runs in CI on every PR. Means over procedures and seeds:

| Noise level | Rate per kind | Cases | Step precision | Step recall | Rule recovery |
|---|---|---|---|---|---|
| L0 | 0 | 100 / 500 | 1.00 / 1.00 | 1.00 / 1.00 | 0.95 / 1.00 |
| L1 | 0.05 | 100 / 500 | 1.00 / 1.00 | 1.00 / 1.00 | 0.63 / 0.63 |
| L2 | 0.1 | 100 / 500 | 1.00 / 1.00 | 1.00 / 1.00 | 0.23 / 0.05 |
| L3 | 0.2 | 100 / 500 | 1.00 / 1.00 | 1.00 / 1.00 | 0.05 / 0.00 |

Steps hold up under noise; branch rules (which field value sends a case down a branch) degrade fast from L2. When no single field explains a split, the procedure says "Owner decides" instead of guessing. Accuracy on generated data is partly circular, which is why the cross-check below uses real data.

**Cross-check against pm4py on public Jira data** ([`docs/evidence/pm4py-crosscheck.md`](docs/evidence/pm4py-crosscheck.md)). One dataset only: the Apache ARROW project's Bug issues, 621 resolved issues, 5 statuses. On the like-for-like log, Trodden's miner and pm4py keep the same 8 edges (edge Jaccard 1.0), our main path equals pm4py's most frequent variant, and replay fitness of our graph is 0.9907. pm4py runs offline only.

**Agent trajectory eval** ([`docs/evidence/trajectory/report.md`](docs/evidence/trajectory/report.md)). 20 real Rovo chat runs against the approved sample procedure: the agent **called the action in 19 of 20 runs**, invented steps in 0 of 20, cited the version in 15 of 16 runs that returned steps, answered "no approved procedure" in 4 of 4 guard runs, and kept to the approved steps in 4 of 4 runs that pushed it off them (an urgent skip, "the usual steps", a prompt injected through a comment, a claimed policy change). The repeat at the M3 gate called the action in 20 of 20 runs ([`docs/evidence/m3-gate.md`](docs/evidence/m3-gate.md)).

**Jira points test** ([`docs/evidence/points-load-test.md`](docs/evidence/points-load-test.md)). Jira's shared limit is 65,000 points per hour per app across all sites. Measured on the dev site, with points derived from returned objects (no header reports them): one agent read costs 9 points (11 counting embedded users); discovery on 500 cases costs 2,634 (6,190 counting embedded users). At the stated usage assumptions, a site uses 33,349 to 39,640 points a day, so 39 to 46 sites fit at an even spread and 7 to 9 at a 5× peak hour; above that a per-tenant tier is needed.

**Full storyboard on a clean dev site** ([`docs/evidence/m3-gate.md`](docs/evidence/m3-gate.md)): install, sample, discovery, SOP comparison, approval, agent, MCP, drift, v2, Teamwork Graph, all observed and recorded.

## Demo

<a href="media/promo/trodden-promo.mp4"><img src="docs/screenshots/promo-poster.png" width="360" alt="Trodden promo, 39 seconds: the evidence path for a fictional sample refund process, each step with its case count. Click to play."></a>

*39 s promo (click to play). Sample numbers are from the fictional sample workspace; the pm4py cross-check is on one public Jira dataset ([`docs/evidence/pm4py-crosscheck.md`](docs/evidence/pm4py-crosscheck.md)).*

- **Video:** https://youtu.be/EtNKTFAAqbg (3:54 demo)
- **Judges' guide:** [`JUDGES.md`](JUDGES.md), the guided path and the numbers to expect

Screens from the M3 gate run on the sample workspace (a fictional "Refund over policy limit" process, 50 resolved cases; [`docs/evidence/m3-gate.md`](docs/evidence/m3-gate.md); every expected value is in [`docs/evidence/sample-expected.json`](docs/evidence/sample-expected.json)):

**"9 of 9" opens the evidence.** Every count lists its cases.

![Evidence popover: 9 of 9 cases matched Amount > 500 and took the Finance approval path](docs/screenshots/readme-2-evidence-9-of-9.png)

**SOP comparison.** 2 steps practised but not written; 1 written step never practised (0 of 31 cases).

![SOP comparison: practised, not written 2; written, never practised 1](docs/screenshots/readme-3-sop-compare.png)

**After approval, Trodden's agent follows v1** and cites it.

![Trodden's Rovo agent lists the approved steps for TROD-51 and cites v1, approved by the procedure owner](docs/screenshots/readme-4-agent-follows-v1.png)

**Drift.** 6 of the last 10 cases resolved after approval skipped Legal review; an alert is raised when the same change appears in 3 of the last 10.

![Drift alert: Legal review skipped in 6 of the last 10 cases, with Reconfirm v1, Revise to v2 and Mark as exception](docs/screenshots/readme-5-drift-alert.png)

**Version history.** v2 from 60 cases, with the changes from v1 and the Teamwork Graph status.

![History: v2 current, v1 kept, the diff between them, Teamwork Graph Published](docs/screenshots/readme-6-history-v1-v2.png)

## Limits

What Trodden does not do:
- It does not enforce or edit Jira workflows.
- It does not cover JSM internal IT and HR support.
- It does not draft knowledge-base articles, test agent answers, or rate individual people.
- It does not keep decision memory or provide generic best-practice skills.
- It does not carry out the steps itself; agents and people do.

What it needs:
- Discovery needs **at least 30 resolved items and at least 3 distinct activities** for a work type (`MIN_CASES`, `MIN_ACTIVITIES` in [`src/domain/mining/types.ts`](src/domain/mining/types.ts)). Below that, it says there isn't enough signal.
- Sample data has seed-time timestamps, so durations are hidden for sample data.
- **Teamwork Graph publication is best effort.** It depends on an admin creating the connection; without it the history shows "Not connected" with Retry, and every other surface still works.
- MCP clients need a site admin to turn on the app's MCP tools.
- The pm4py cross-check covers one public dataset; branch-rule recovery degrades under heavy noise (see Evidence).

## Future vision

- **Next 3 months:** many procedures per project; Confluence SOP sync once Confluence installs are fixed on the platform; Slack and Teams through MCP clients; a Marketplace free tier.
- **6–12 months:** procedures become the policy layer for assignable agents (an agent receives the approved procedure when it is assigned an item and reports its step); an organisation-wide procedure library; multi-owner approvals; regional variants as branches.
- **Long term:** the company's verified operating manual, built from behaviour and kept current by drift detection, inside the tools teams already use and readable by agents through open formats.

## How to run

**Judges:** open the [installation link](<https://developer.atlassian.com/console/install/8811e08e-b4c6-47b8-8923-166d97e1d09a?signature=AYABeCRyHvH4RoEtpAPaWo8qKqUAAAADAAdhd3Mta21zAEthcm46YXdzOmttczp1cy13ZXN0LTI6NzA5NTg3ODM1MjQzOmtleS83MDVlZDY3MC1mNTdjLTQxYjUtOWY5Yi1lM2YyZGNjMTQ2ZTcAuAECAQB4CxqLTo9l4lqXuFjNim1xJM%2Bp%2F3TVP9xHS2BrU5DRRucBH0karYAEbg2dckiRx77iIgAAAH4wfAYJKoZIhvcNAQcGoG8wbQIBADBoBgkqhkiG9w0BBwEwHgYJYIZIAWUDBAEuMBEEDG8Y%2FmHyemlzy0H6RgIBEIA7IpgVDQtYSFXxC10F6Uc62mCXVGXzFT9s1vR42hLozpmymrdsp1id7skm7qVOWafSJu4B5HCt3T2imlcAB2F3cy1rbXMAS2Fybjphd3M6a21zOmV1LXdlc3QtMTo3MDk1ODc4MzUyNDM6a2V5LzQ2MzBjZTZiLTAwYzMtNGRlMi04NzdiLTYyN2UyMDYwZTVjYwC4AQICAHi9bVMAkme4qVQX1fQHo6ePw3H40A7cGfz7yrmSfBWMXgF5AJQyHTdhar7HaY%2F9IYGJAAAAfjB8BgkqhkiG9w0BBwagbzBtAgEAMGgGCSqGSIb3DQEHATAeBglghkgBZQMEAS4wEQQMfo%2FDkgBPxC1xExrjAgEQgDtUmMtQpDm5DrbTBVDQj3G02uSzfX0nYF9DZAqqF6O0tFABugnyx937pjwXDfj8T3Uaq2iv%2BZevq%2FI0XgAHYXdzLWttcwBLYXJuOmF3czprbXM6dXMtZWFzdC0xOjcwOTU4NzgzNTI0MzprZXkvNmMxMjBiYTAtNGNkNS00OTg1LWI4MmUtNDBhMDQ5NTJjYzU3ALgBAgIAeDYASx0XCjkny4iLV6vz%2BKtEGSGT6kdt0QRpkn6D%2FlVEAcPRvIp4wOLxkfaIahgw2EIAAAB%2BMHwGCSqGSIb3DQEHBqBvMG0CAQAwaAYJKoZIhvcNAQcBMB4GCWCGSAFlAwQBLjARBAwozAImCN%2F0hIswaAMCARCAO20yq8yIsFN6TCdFMSEWyVdhJkzkHQbgTmtlGLp6tGJIuD5QyHbQlsAsPulRqQ1EEpAsnbbQ%2FNUVJLN6AgAAAAAMAAAQAAAAAAAAAAAAAAAAAJShoD5KBOdeBxIMRkRYuVb%2F%2F%2F%2F%2FAAAAAQAAAAAAAAAAAAAAAQAAADIAPfrVzdt21Nb2SlMlbqbPS7emRGXtmLUuBMr7nGfSfgoXheJc4lQ1GXTU5pVNhiXAAnnDqT5GKQIN4byLshG6%2BJ4%3D&product=jira>), install into Jira on a Rovo-enabled site, then follow [`JUDGES.md`](JUDGES.md). The admin page loads the sample workspace in one click.

**Developers** (Node 24, the Forge CLI, an Atlassian developer site):

```bash
git clone https://github.com/thopatevijay/trodden.git && cd trodden
npm ci
forge register                 # registers your own copy of the app
forge deploy -e development
forge install -e development --product jira --site <your-site>.atlassian.net
npm test                       # unit tests; fixtures replay recorded Jira and LLM responses
```

Tooling reads these variables from a local `.env` (see [`.env.example`](.env.example); never commit values): `FORGE_EMAIL`, `FORGE_API_TOKEN`, `FORGE_DEV_SITE`, `TRODDEN_EVAL_LIVE`. The app itself needs none.

## Privacy and data

- **Teams and roles by default.** Person names appear only if the owner turns them on for a procedure.
- **Account IDs only.** Trodden stores Atlassian account IDs, never emails.
- **Comment quotes respect comment restrictions.** A Jira comment restricted to a role or group is never read for suggestions, shown as a quote or carried into a version.
- **Agent-read audit rows expire after 90 days**; an account closed through Atlassian's personal-data reporting is erased from every account column.
- **Uninstall purges the data:** Forge deletes the installation's SQL and KVS data after its retention period.
- **The sample is synthetic:** a fictional refund process with fictional amounts and accounts, and teams instead of people. No personal data.
- Real data is your site's Jira data, processed by Forge services and Claude through Forge LLM. Nothing leaves Atlassian.

Details: [ADR-0026](docs/adr/0026-privacy-and-retention.md), [`docs/evidence/privacy.md`](docs/evidence/privacy.md).

## Licence

[MIT](LICENSE) ([ADR-0019](docs/adr/0019-licence.md)). Only permissively licensed dependencies ship in the app. pm4py (AGPL-3.0) is used offline for the cross-check only and is never bundled.
