---
title: "M4-02 · README for judges: problem, solution, why now, architecture, demo, future, how to run"
milestone: "M4 · Submission"
labels: ["docs"]
blocked_by: ["M3-GATE"]
estimate: "3h"
resources: []
needs: ["P-23"]
---

## Context

The README is the first thing a judge opens after the video. It carries **Potential Impact**
(verified pain quotes, a named audience), **Innovation** (evidence per step + owner approval +
versions + drift + served to every agent, with a prior-art comparison) and **Presentation**
(PROJECT.md §7). Every claim must be demonstrable or measured in `docs/evidence/` (claims
discipline): accuracy per noise level only (ADR-0014), no "agent adherence %", no "Rovo returns it
first", no durations from sample data (ADR-0021).

After M4-CLEANUP, `PROJECT.md` and the workflow files are untracked, so the README must stand on its
own and cite only public files: `docs/architecture.md`, `docs/adr/`, `docs/design/`,
`docs/evidence/`, `docs/screenshots/`, `JUDGES.md`.

## Scope

`README.md`, sections in this order:

1. **One-line pitch** + installation link + video link (the video link is filled once M4-03
   uploads; until then the literal `VIDEO_URL_PENDING`, which the gates reject)
2. **Problem** — the pain table with the verified quotes from PROJECT.md §2, each linked to its
   source; who suffers today (process owner, new joiner, agent builder, auditor). State that the
   "exception handling lives in old tickets" link is an inference
3. **Solution** — the core journey in eight steps; the unique insight: the procedure is *distilled
   from resolved history with evidence counts*, approved by an owner, served to every agent and
   watched for drift. The LLM writes wording only (ADR-0008)
4. **Why now** — Rovo agents, rovo:mcp and Teamwork Graph give one procedure five surfaces
   (ADR-0009); agents improvise without one
5. **Prior art** — a short comparison table (written SOP pages, process-mining tools, hand-written
   agent instructions) against "evidence per step, owner-approved, served to agents, drift-watched"
6. **Architecture** — the system diagram from `docs/architecture.md` §4, the trust boundary ("Runs
   on Atlassian", no egress), and one line per key decision linking its ADR (Jira-only, Forge SQL
   append-only, async pipeline, LLM for wording only, read-only agent with caps and kill switch,
   Teamwork Graph principals)
7. **Evidence** — step precision/recall per noise level, the pm4py cross-check, the points test,
   each linked to `docs/evidence/`; the trajectory-eval result (M2-10) stated as runs that called
   the action out of runs made, not as adherence
8. **Demo** — video link, 4–6 screenshots from `docs/screenshots/`, link to `JUDGES.md` for the
   ten-minute path and expected numbers
9. **Limits** — PROJECT.md §9 (what it does not do; ≥ 30 items and ≥ 3 activities; Teamwork Graph
   best effort)
10. **Future vision** — PROJECT.md §11 (3 months, 6–12 months, long term)
11. **How to run** — judges: the installation link and `JUDGES.md`; developers: clone, `npm ci`,
    `forge register`, `forge deploy -e development`, `forge install`, `npm test`; env var names from
    `.env.example` only, never values
12. **Privacy and data** — roles by default, account IDs only, 90-day agent-read retention, purge on
    uninstall (ADR-0026); synthetic sample, no personal data (PROJECT.md §9.1)
13. **Licence** — MIT (ADR-0019); pm4py used offline only, never bundled

## Out of scope

- `JUDGES.md` content (M4-01) and Devpost text (M4-04)
- New screenshots of features beyond those already in `docs/screenshots/` (take any missing ones
  from the dev site only if a screen is not yet captured; no mock images)

## Acceptance Criteria

- [ ] All 13 sections present, in order (grep below)
- [ ] Every relative link in `README.md` resolves to a file that is tracked **and** not on
      M4-CLEANUP's untrack list (script below prints nothing)
- [ ] No banned claim: "adherence", "returns it first", durations on sample data, an accuracy
      figure without a noise level
- [ ] Every number in the README appears in a file under `docs/evidence/` or in
      `docs/evidence/sample-expected.json` (listed on the issue, number → file)
- [ ] The installation link equals the one in `JUDGES.md`
- [ ] `VIDEO_URL_PENDING` replaced once M4-03 posts the URL (checked again at M4-GATE)
- [ ] `./scripts/landing-checks.sh --fast` passes

## Deliverables

- `README.md`
- `docs/screenshots/readme-*.png` (only if missing)

## Validation Gate

```bash
set -euo pipefail
for h in 'Problem' 'Solution' 'Why now' 'Prior art' 'Architecture' 'Evidence' 'Demo' 'Limits' \
         'Future vision' 'How to run' 'Privacy' 'Licence'; do
  grep -qE "^## .*$h" README.md || { echo "missing section: $h"; exit 1; }
done
INTERNAL='^(\.github/plan/|PROJECT\.md$|WORKFLOW\.md$|CLAUDE\.md$|\.claude/(commands|agents)/|docs/(engineering-standards|PREREQS|budget)\.md$)'
grep -oE '\]\([^)]+\)' README.md | sed -E 's/^\]\(//; s/\)$//; s/#.*$//' | grep -v '://' | grep -v '^$' \
  | sort -u | while read -r p; do
  git ls-files --error-unmatch -- "$p" >/dev/null 2>&1 || echo "untracked link: $p"
  echo "$p" | grep -E "$INTERNAL" && echo "links an internal file: $p" || true
done | tee "$TMPDIR/readme-links.txt"
[ ! -s "$TMPDIR/readme-links.txt" ]
! grep -niE 'adherence|returns it first' README.md || exit 1
diff <(grep -oE 'https://developer\.atlassian\.com/console/install/[^ )]+' README.md | sort -u) \
     <(grep -oE 'https://developer\.atlassian\.com/console/install/[^ )]+' JUDGES.md | sort -u)
./scripts/landing-checks.sh --fast
```

## Handoff → M4-04 (Devpost text reuses the problem, solution and future sections), M4-GATE

Comment with the number → evidence-file list and whether `VIDEO_URL_PENDING` is still present.
