---
title: "M0-01 · Organiser questions: MCP test path, Teamwork Graph allowlist, sample project, app.rovo, financial data, payout"
milestone: "M0 · Recon & Bootstrap"
labels: ["owner", "recon"]
blocked_by: []
estimate: "1h"
resources: []
needs: ["P-26", "P-32"]
---

## Context

Six open questions in `PROJECT.md` §1 decide whether three bonus paths and the hero demo survive on a
judge's site. Asking now buys the answer time (the Devpost manager answers in days, and some threads
go unanswered: ft-46144, ft-46161). Each question maps to a risk in `PROJECT.md` §10:

| # | Question | Why it matters | Rubric / ADR |
|---|---|---|---|
| Q1 | How will judges test `rovo:mcp`, given the Jira + Confluence install bug (community thread 103670, forum ft-46161)? Will judges' sites have "Expose tools" enabled, or must the guide ask the judge (a site admin) to toggle it? | MCP bonus demonstrable or not | Best app with Atlassian MCP; ADR-0002, ADR-0009 |
| Q2 | Does a Teamwork Graph (`graph:connector`) app shared by installation link need an allowlist or EAP flag on judges' sites? | TWG bonus path | Best Teamwork Graph integration; ADR-0025 |
| Q3 | May an installed app create a sample project (and three global custom fields) on a judge's site, as the admin who clicks "Load sample"? | The hero screen runs on the sample | Technological Implementation, Presentation; ADR-0021 |
| Q4 | `app.rovo` is required from 5 Jan 2027 but CLI 16.1.0 rejects it. Is the version deployed before 22 Dec the one judged, and will it keep working for judges after 5 Jan without a redeploy? | Freeze plan | ADR-0009, ADR-0016 |
| Q5 | Does the Teamwork Graph "financial data regulated under applicable Laws" prohibition cover a *procedure document about refunds* (steps and team names, fictional amounts as thresholds; no payment or account data)? | Whether the sample procedure may be published to TWG | ADR-0025, ADR-0026 |
| Q6 | How are prizes paid to a winner in India (tax forms, W-8BEN, bank transfer vs other)? | Owner's eligibility paperwork | — |

The worker **drafts only**. The owner posts (forum rule in `CLAUDE.md`: never post without the owner).

## Scope

1. Read the existing forum threads first (Devpost `https://codegeist2026.devpost.com/forum_topics`,
   in particular ft-45901, ft-45952, ft-46144, ft-46156, ft-46161) so no question repeats an answered
   one; where a thread already asks it (Q1 ≈ ft-46161, Q6 ≈ ft-46144), draft a **reply on that thread**
   instead of a new topic.
2. Draft the posts in `docs/outreach/organiser-questions.md` (gitignored): one short post per topic,
   neutral, specific, with the exact module names and doc links, and no product secrets beyond what
   the question needs (no idea dossier, no architecture). Group Q1–Q5 into at most two posts (Rovo/MCP;
   Teamwork Graph) so the manager can answer in one go; Q6 is a reply on ft-46144.
3. Draft the same Q2 and Q5 as an Atlassian Developer Community post (tag `codegeist-2026`), because
   Atlassian staff answer platform questions there faster than Devpost.
4. After the owner posts: record the thread URLs in `.dev-refs.md` ("Organiser questions" row) and in
   a "Posted" table at the end of the draft file.
5. When an answer arrives (now or later in M0): tick the matching checkbox in `PROJECT.md` §1 with a
   one-line answer and the thread link, and post a handoff comment to the dependent ticket (see Handoff).
   An answer still missing at the M0 gate is logged to `BL-01` with the fallback the plan already has.

## Out of scope

- Posting, replying, or logging in to Devpost or the community site (owner only)
- Changing ADRs or ticket scope because of an answer (the dependent ticket does that, or BL-01)
- Any question about judging outcomes or competitors

## Acceptance Criteria

- [ ] `docs/outreach/organiser-questions.md` holds ready-to-paste text for Q1–Q6, each mapped to its
      destination (new Devpost topic, reply on ft-46161, reply on ft-46144, community post)
- [ ] Each drafted question is answerable with yes/no or one fact, and links the doc it is about
- [ ] The draft names no secret, site hostname, app ID or account ID (grep below returns nothing)
- [ ] `docs/outreach/` is gitignored and nothing from it is tracked (`git check-ignore` passes)
- [ ] **Owner** has posted every draft; their URLs are in `.dev-refs.md` and the draft's "Posted" table
- [ ] For every answer received before the M0 gate, `PROJECT.md` §1 has the box ticked with the answer
      and link; every unanswered question has a BL-01 entry naming its fallback

## Deliverables

- `docs/outreach/organiser-questions.md` (gitignored, local only)
- `.dev-refs.md` "Organiser questions" row (gitignored, local only)
- `PROJECT.md` §1 checkboxes updated as answers arrive (tracked; the only tracked change)

## Validation Gate

```bash
set -euo pipefail
f=docs/outreach/organiser-questions.md
test -f "$f"
for q in Q1 Q2 Q3 Q4 Q5 Q6; do grep -q "^### $q" "$f" || { echo "missing $q"; exit 1; }; done
grep -q 'rovo:mcp' "$f" && grep -q 'app.rovo' "$f" && grep -q 'graph:connector' "$f"
# no hostnames other than public doc/forum hosts, no app ARIs, no account IDs
if grep -nE '[a-z0-9-]+\.atlassian\.net|ari:cloud:ecosystem::app/[0-9a-f-]{36}|712020:' "$f"; then echo "forbidden match above"; exit 1; fi
git check-ignore -q "$f"
test -z "$(git ls-files docs/outreach)"
grep -q 'Organiser questions' .dev-refs.md
./scripts/check-no-secrets.sh
```

## Handoff

- **M0-05** needs Q1 (judge MCP path) and Q4 (`app.rovo`) answers, or "unanswered" so it keeps the
  freeze-plus-branch fallback.
- **M2-04** needs Q3 (may the app create a project and global fields on a judge's site).
- **M2-11** needs Q1 (whether the judges' guide asks the judge to toggle "Expose tools").
- **M3-06** needs Q2 (allowlist) and Q5 (financial-data scope) before publishing the sample procedure.
- **M4-01** needs every answer for the judges' guide; **M4-04** needs Q6 only if a prize is won.
- Comment on this issue: the posted URLs and the status of each question (answered / pending).
