---
title: "M4-SUBMIT · Submit on Devpost (owner; repo public only with the owner's OK)"
milestone: "M4 · Submission"
labels: ["owner"]
blocked_by: ["M4-GATE"]
estimate: "1h"
resources: []
needs: ["P-07", "P-26", "P-27", "P-30"]
---

## Context

The deadline is **Tue 22 Dec 2026, 12:00 PT** (Wed 23 Dec 01:30 IST). Our target is to submit by
**Tue 22 Dec, 18:00 IST**, leaving margin for form or upload problems (PROJECT.md §1). Submission,
forum posts and making the repo public are the owner's actions (CLAUDE.md "Never"). The rules set
no repo visibility requirement, but a public repo lets judges read the code, the architecture and
the evidence (Presentation, Technological Implementation); it goes public **only with the owner's
explicit OK**, after M4-CLEANUP has removed the workflow files from the tracked tree. History is
never rewritten.

Production is frozen (ADR-0009, ADR-0016): nothing deploys after this.

## Scope

1. **Pre-flight** (worker, read-only): M4-GATE says "ready to submit"; the Devpost draft
   (`docs/outreach/devpost.md`) is final; the links in it match `README.md` and `JUDGES.md`
2. **Repo visibility**: ask the owner. With the owner's explicit OK recorded on this issue, the
   worker or the owner runs
   `gh repo edit thopatevijay/trodden --visibility public --accept-visibility-change-consequences`.
   Without it, the repo stays private and the Devpost form gets no repo link
3. **Submit** (owner): paste the draft into the Devpost form, choose **Apps for Business Teams**,
   tick the bonuses decided in M4-04, answer the AI-tools question, add the installation link and
   the YouTube URL, and submit by **22 Dec 18:00 IST**
4. **Post-submit check** (worker): logged-out checks that the repo (if public), the video and the
   Devpost project page load; the submission shows as submitted (owner screenshot)
5. **Judging window note** on the issue: production frozen; dev site and Forge LLM budget cap kept
   in place through 3 Feb 2027; who watches the forum for judge questions (owner)

## Out of scope

- Any code, manifest or production change
- Editing the submission after the deadline

## Acceptance Criteria

- [ ] M4-GATE's report says "ready to submit" (linked)
- [ ] The owner's decision on repo visibility is recorded; if public, the logged-out check returns
      200 and `gh repo view` shows `PUBLIC`
- [ ] **The owner submitted** on Devpost before 22 Dec 18:00 IST (screenshot and timestamp on the
      issue); the deadline is 22 Dec 12:00 PT at the latest
- [ ] The submitted links (installation link, video, repo) match `README.md` and `JUDGES.md`
- [ ] The video URL is reachable logged out
- [ ] Judging-window note posted

## Deliverables

- The Devpost submission (owner) and the post-submit comment on this issue

## Validation Gate

```bash
set -euo pipefail
gh repo view thopatevijay/trodden --json visibility --jq .visibility
# only if the owner made it public:
if [ "$(gh repo view thopatevijay/trodden --json visibility --jq .visibility)" = "PUBLIC" ]; then
  curl -fsS -o /dev/null -w '%{http_code}\n' https://github.com/thopatevijay/trodden
fi
URL=$(grep -oE 'https://(www\.)?(youtube\.com/watch\?v=|youtu\.be/)[A-Za-z0-9_-]+' README.md | head -1)
curl -fsS "https://www.youtube.com/oembed?format=json&url=$URL" >/dev/null && echo "video reachable"
for u in $(grep -oE 'https://(developer\.atlassian\.com/console/install/[^ )]+|(www\.)?youtube\.com/watch\?v=[A-Za-z0-9_-]+|youtu\.be/[A-Za-z0-9_-]+)' docs/outreach/devpost.md | sort -u); do
  grep -qF "$u" README.md || { echo "Devpost link not in README: $u"; exit 1; }
done
TZ=Asia/Kolkata date '+%Y-%m-%d %H:%M IST'   # must be before 2026-12-22 18:00 IST at submission
```

## Handoff → BL-01 (judging window)

Comment with the Devpost project URL, the submission time in IST and PT, the repo visibility, and
who watches the forum during judging.
