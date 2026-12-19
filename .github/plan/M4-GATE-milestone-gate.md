---
title: "M4-GATE · Final gate from a clean clone: the public tree, the frozen release, the full storyboard"
milestone: "M4 · Submission"
labels: ["gate"]
blocked_by: ["M4-CLEANUP"]
estimate: "2h"
resources: ["DEV_SITE"]
needs: ["P-01", "P-07", "P-08", "P-12", "P-13", "P-14", "P-15", "P-16", "P-23", "P-27"]
---

## Context

The last check before submission, run the way a judge meets the project: a **clean clone** of the
public tree after M4-CLEANUP, and a **fresh install through the installation link** of the frozen
v1.0.0 production release on a clean site. Never a warm environment. It proves the disqualifiers do
not apply (installable via link, working exactly as shown in the video, video public and < 5:00,
no `licensing`, Jira-only; PROJECT.md §1) and that every M4 deliverable is in place.

M4-CLEANUP is blocked by every other M4 build ticket (M4-01…06; M4-06 is blocked by the M4-07…11
product fixes), so this gate covers the whole milestone through it. Production is frozen (M4-06):
this gate never deploys to production. A failure here is fixed only if it can land without a production deploy (docs, README, guide); a
product defect is reported to the owner at once, with the freeze trade-off, and never deferred
silently. Gates never defer features.

## Scope

Run in order and record each result on the issue:

1. **Clean clone** of `main` at the M4-CLEANUP merge commit into `$TMPDIR`; `npm ci`;
   `./scripts/landing-checks.sh` (full level); CI green on that commit
2. **Public tree**: no internal path tracked (M4-CLEANUP's list); every path cited by a tracked
   file is tracked; no `VIDEO_URL_PENDING` or `<filled by M4-06>` placeholder anywhere
3. **Release**: `v1.0.0` is the production version recorded in `JUDGES.md`; `manifest.yml` has no
   `licensing` and no Confluence scope
4. **Clean site**: on the dev site, "Remove sample" and uninstall Trodden (data purged, ADR-0026),
   then install **through the installation link** from `JUDGES.md`, into Jira only. Migrations run
   on install (ADR-0023); the admin health panel shows them done
5. **Full storyboard, following `JUDGES.md` literally**: load the sample through the admin UI →
   "Find the procedure" → evidence → paste the SOP → approve v1 → Rovo agent follows v1 and cites
   it → issue panel audit line → MCP client `get_procedure` and `skill.md` → "No approved
   procedure" on a work type without one → "Simulate new work" → drift alert → revise to v2 →
   version history. Teamwork Graph: connect per the guide and see the published document, or the
   "Not connected" state if the connection is not made
6. **Numbers**: every value a judge sees matches the `JUDGES.md` expected-numbers table; screenshot
   per row in `$TMPDIR`, listed on the issue
7. **Video**: the YouTube URL in `README.md` is public (owner confirms in YouTube Studio), < 5:00,
   and each storyboard scene behaves on v1.0.0 as it does in the video (scene-by-scene note)
8. **Live fixture recordings** (owner decision 2026-12-17, BL-01 comment 7790218580), on the same
   install, after step 5 has loaded the sample and resolved new work. Record each one scrubbed
   (no personal data, account IDs only) into `fixtures/jira/`, and point its replay test at it:
   - BL-01 7656612560: `createmeta` for the sample work type, and `issue/bulkfetch` with
     `fields: [<Account type field id>]` → the option-name tests in `src/adapters/jira/`
   - BL-01 7667298035: one live `avi:jira:updated:issue` resolution event, captured from the
     trigger's log → `src/handlers/triggers/issue-resolved.test.ts`
   - BL-01 7667298287: one `GET /rest/api/3/issue/{id}?fields=project,…` response, and one Forge
     SQL guarded `INSERT … SELECT … WHERE NOT EXISTS` on `conformance_check` (one inserted, one
     duplicate) → `conformance-check.test.ts`

   These land as a test-only PR (fixtures and tests, no product code), so no production deploy is
   needed. A replay that exposes a product defect is reported to the owner at once with the
   freeze trade-off, as above.
9. **Submission readiness**: the Devpost draft (M4-04) links match `README.md` and `JUDGES.md`;
   the M4-05 outcome (listing reference or not-chosen) is recorded; the repo is **still private**
   until M4-SUBMIT

## Out of scope

- Production deploys (frozen)
- Making the repo public or submitting (M4-SUBMIT, owner)

## Acceptance Criteria

- [ ] Clean clone: `npm ci` and full `./scripts/landing-checks.sh` pass; CI green on the merge commit
- [ ] No internal path tracked; the citation check prints nothing; no placeholders remain
- [ ] `JUDGES.md` records `v1.0.0` with a Forge production version; the manifest has no
      `licensing` and no Confluence scope
- [ ] Fresh install through the installation link on the cleaned dev site succeeds (screenshot)
- [ ] Every storyboard scene works on v1.0.0 from that install (scene-by-scene result on the issue)
- [ ] Every expected number in `JUDGES.md` matches the screen; `npx vitest run test/docs` passes
- [ ] The video is public, under 5:00, and matches v1.0.0 behaviour scene by scene
- [ ] The three live recordings (BL-01 7656612560, 7667298035, 7667298287) are in `fixtures/jira/`,
      scrubbed, and their replay tests pass. Each BL-01 entry is updated to "recorded in #<PR>"
- [ ] Devpost draft links consistent; M4-05 outcome recorded; repo visibility still private

## Deliverables

- A gate report comment on this issue (results, screenshots listed, the merge SHA, the version)
- The step 8 recordings in `fixtures/jira/` with their replay tests (one test-only PR)

## Validation Gate

```bash
set -euo pipefail
tmp=$(mktemp -d "$TMPDIR/m4gate.XXXX")
git clone -q "$(git remote get-url origin)" "$tmp/c" && cd "$tmp/c"
npm ci
./scripts/landing-checks.sh
INTERNAL='^(\.github/plan/|PROJECT\.md$|WORKFLOW\.md$|CLAUDE\.md$|\.claude/(commands|agents)/|scripts/(waves|bootstrap_github|check-prereqs|check-plan)\.py$|docs/(engineering-standards|PREREQS|budget)\.md$)'
! git ls-files | grep -E "$INTERNAL" || exit 1
missing=$(git grep -hoE '(docs|scripts|infra|fixtures|\.github)/[A-Za-z0-9_./-]+\.(md|ts|tsx|js|mjs|json|ya?ml|sh|py)' \
  | sort -u | while read -r p; do git ls-files --error-unmatch -- "$p" >/dev/null 2>&1 || echo "$p"; done)
[ -z "$missing" ] || { printf 'MISSING:\n%s\n' "$missing"; exit 1; }
! git grep -nE 'VIDEO_URL_PENDING|<filled by M4-06>' -- ':!.github/plan' || exit 1
grep -qE '^Version under test: v1\.0\.0 \(Forge production version [0-9]+\.[0-9]+\.[0-9]+' JUDGES.md
! grep -nE '^\s*licensing\s*:|confluence' manifest.yml || exit 1
npx vitest run test/docs
gh run list --commit "$(git rev-parse HEAD)" --json name,conclusion --jq '.[] | select(.conclusion != "success")' | tee "$tmp/ci.txt"
[ ! -s "$tmp/ci.txt" ]
URL=$(grep -oE 'https://(www\.)?(youtube\.com/watch\?v=|youtu\.be/)[A-Za-z0-9_-]+' README.md | head -1)
curl -fsS "https://www.youtube.com/oembed?format=json&url=$URL" >/dev/null
[ "$(gh repo view --json visibility --jq .visibility)" = "PRIVATE" ]
# Steps 4–7 (uninstall, install via link, storyboard, numbers, video match) are run in the browser on
# the dev site; results and screenshots go on the issue.
# Step 8: after the recordings PR merges, the replays pass and no recording carries an email
npx vitest run src/adapters/jira src/handlers/triggers/issue-resolved src/handlers/consumers/conformance-check
! git grep -nE '[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[a-z]{2,}' -- fixtures/jira/ || exit 1
```

## Handoff → M4-SUBMIT (submit)

Comment with the merge SHA, the version under test, the scene-by-scene result, and "ready to
submit" or the list of blockers. The owner reads this before M4-SUBMIT.
