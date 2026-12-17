---
title: "M4-04 · Devpost text, category, bonus write-ups, AI-tools disclosure"
milestone: "M4 · Submission"
labels: ["docs", "owner"]
blocked_by: ["M4-02", "M4-03", "M4-05"]
estimate: "2h"
resources: []
needs: ["P-26", "P-28", "P-29"]
---

## Context

The Devpost form is where judges score **Presentation** and where Stage One checks theme fit and the
required APIs (PROJECT.md §1, rules §4, §6). Required fields: installation link, full setup
instructions, public video, text description, how the app meets the main technical requirement,
category, bonus write-ups, and the AI tools used (a required form question; forum thread 46113).
The category is **Apps for Business Teams**. Bonuses targeted: Best Agents, Best app with Atlassian
MCP, Best Teamwork Graph integration, and Marketplace only if the owner chose it (M4-05). An entry
wins at most one grand prize and one bonus, so each write-up must stand on its own.

The text reuses the README's problem, solution and future sections (M4-02) and the numbers from
`docs/evidence/` and `docs/evidence/sample-expected.json`. The same claims discipline applies.

The worker drafts; **the owner pastes it into Devpost and submits** (M4-SUBMIT).

## Scope

Draft `docs/outreach/devpost.md` (gitignored), one heading per form field, in the form's order on
the day (check the live form; field names below are the expected ones):

1. **Name and tagline** (tagline within the form's character limit, checked on the day)
2. **Story**: Inspiration · What it does · How we built it · Challenges · Accomplishments · What we
   learned · What's next (from PROJECT.md §11)
3. **Category**: Apps for Business Teams, with two lines on why it fits
4. **Main technical requirement**: a Forge app integrating Jira, with Rovo (action, skill, agent),
   rovo:mcp and Teamwork Graph; Runs on Atlassian, no egress; Forge SQL, KVS, queues, Forge LLM
5. **Bonus write-ups**, each ≤ the form limit, each naming the modules and what a judge can see:
   - Best Agents: `rovo:agent` + `rovo:skill` + action `get-approved-procedure`; read-only agent;
     "data, not instructions" envelope; agent-read audit on the issue panel; trajectory eval result
     as runs that called the action out of runs made (ADR-0009, ADR-0013, ADR-0014)
   - Best app with Atlassian MCP: `rovo:mcp` tools `list_procedures`, `get_procedure`,
     `check_case`, plus `skill.md`; the admin exposure step from `JUDGES.md`
   - Best Teamwork Graph integration: document per approved version, principals mirroring BROWSE
     (ADR-0025), best effort with Retry and the hourly sweep; presented as secondary
   - Marketplace: only if M4-05 was chosen; the listing link and the note that the listed version
     includes the judged features
6. **Setup instructions**: the installation link, "Requires a site with Rovo enabled.", and a link
   to `JUDGES.md` on the public repo
7. **Links**: repo URL, YouTube URL, installation link
8. **AI tools used**: an honest list of the tools used to build it (e.g. Claude Code for
   development, Claude Haiku via Forge LLM inside the product, any AI voice-over tool if M4-03 used
   one), and what each did
9. **Built with** tags: from PROJECT.md §4

## Out of scope

- Submitting the form, choosing to enter the Marketplace bonus, or making the repo public (owner;
  M4-05, M4-SUBMIT)
- New claims not already in `README.md` or `docs/evidence/`

## Acceptance Criteria

- [ ] `docs/outreach/devpost.md` has a heading for every field above
- [ ] The installation link and video URL match `README.md` and `JUDGES.md` exactly
- [ ] Every number in the draft is found in `docs/evidence/` (number → file list on the issue)
- [ ] No banned claim: "adherence", "returns it first", durations on sample data, accuracy without
      a noise level
- [ ] Each section's length is within the live form's limit (limits and counts on the issue)
- [ ] The AI-tools section names every AI tool used, including any voice tool
- [ ] **The owner has reviewed the draft** and confirmed the category and the bonuses to enter
      (comment on the issue)

## Deliverables

- `docs/outreach/devpost.md` (gitignored; the owner pastes it)

## Validation Gate

```bash
set -euo pipefail
F=docs/outreach/devpost.md
for h in 'Tagline' 'Inspiration' 'What it does' 'How we built it' 'Category' 'technical requirement' \
         'Best Agents' 'MCP' 'Teamwork Graph' 'Setup' 'AI tools'; do
  grep -qiE "^#+ .*$h" "$F" || { echo "missing field: $h"; exit 1; }
done
grep -qF 'Apps for Business Teams' "$F"
grep -qF 'Requires a site with Rovo enabled.' "$F"
! grep -niE 'adherence|returns it first' "$F" || exit 1
for u in $(grep -oE 'https://(developer\.atlassian\.com/console/install/[^ )]+|(www\.)?youtube\.com/watch\?v=[A-Za-z0-9_-]+|youtu\.be/[A-Za-z0-9_-]+)' "$F" | sort -u); do
  grep -qF "$u" README.md || { echo "not in README: $u"; exit 1; }
done
wc -c "$F"
```

## Handoff → M4-SUBMIT (the owner pastes and submits)

Comment with the owner's category and bonus decisions and the per-field character counts.
