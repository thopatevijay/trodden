---
title: "M4-05 · Marketplace bonus (only if the owner chose it): separate app ID copy, listing submitted"
milestone: "M4 · Submission"
labels: ["owner", "infra"]
blocked_by: ["M0-00", "M3-GATE"]
estimate: "3h"
resources: ["DEPLOY"]
needs: ["P-02", "P-11", "P-25", "P-29"]
---

## Context

A Marketplace bonus is open (PROJECT.md §1, rules §4); the owner decides by about 15 Dec (M0-00).
**If the owner says no, this ticket is closed as not-chosen** with a comment and no file changes, so
M4-CLEANUP is unblocked.

If yes, the judged app must stay untouched: a Marketplace listing pushes toward `licensing` in the
manifest, and `licensing` **breaks the installation link** judges use (CLAUDE.md "Never").
So the listing uses a **separate app ID copy**: the same code, registered as a second Forge app,
with the judged app keeping no `licensing`. The organiser said the listed version must include the
judged features (Devpost forum thread 46156), so the copy is cut from the judged code, not a
cut-down build. The same Jira-only scopes apply (ADR-0002), and the production deploy freeze before
22 Dec applies to both apps (ADR-0009, ADR-0016).

## Scope

1. **Decision**: record the owner's yes/no on this issue. No → close as not-chosen; stop
2. **Copy**: branch `marketplace/listing` cut from `main` at the M3-GATE merge commit (or tag
   `v1.0.0` if M4-06 has run). Its only difference from that commit is `manifest.yml` `app.id`
   (the new ID from `forge register`, run by the worker outside the sandbox with the owner's OK).
   A free listing needs no `licensing`; if the owner wants a paid listing, `licensing` goes **only**
   on this branch, never on `main`
3. **Deploy** the copy to its own production environment (`forge deploy -e production` from the
   branch, with the owner's approval; DEPLOY resource), before the freeze
4. **Listing draft** `docs/outreach/marketplace-listing.md`: name, summary, highlights, screenshots
   from `docs/screenshots/`, the privacy and data-handling answers from ADR-0026 and PROJECT.md
   §9.1 (Runs on Atlassian, no egress, account IDs only), support contact, and every other field the
   partner console asks for on the day
5. **The owner** creates or uses the vendor account and **submits the listing** in the partner
   console; the submission reference and its status go on this issue
6. Re-check the bonus rule text (rules §4, thread 46156) on the day and record what "listed" must
   mean by the deadline (submitted vs approved)

## Out of scope

- Any change to `main`'s `manifest.yml` (no `licensing`, no new app ID on the judged app)
- Pricing strategy beyond a free or paid yes/no
- Waiting for Marketplace approval past the submission deadline

## Acceptance Criteria

- [ ] The owner's decision is recorded on the issue; if no, the issue is closed as not-chosen and
      nothing below applies
- [ ] `main`'s `manifest.yml` still has no `licensing` and its original `app.id` (grep below)
- [ ] `git diff` between the base commit and `marketplace/listing` touches only `manifest.yml`
      (plus `licensing` only if a paid listing was chosen)
- [ ] The copy's production deploy succeeded before 22 Dec (deploy log excerpt on the issue)
- [ ] The listing draft is complete; **the owner submitted it** (submission reference on the issue)
- [ ] The bonus rule's meaning of "listed" is recorded, with the date checked

## Deliverables

- Branch `marketplace/listing`
- `docs/outreach/marketplace-listing.md` (gitignored; the owner submits)

## Validation Gate

```bash
set -euo pipefail
BASE="${BASE:-v1.0.0}"   # or the M3-GATE merge SHA if M4-06 has not run
! git show main:manifest.yml | grep -nE '^\s*licensing\s*:' || exit 1
appid() { git show "$1":manifest.yml | grep -oE 'ari:cloud:ecosystem::app/[A-Za-z0-9-]+' | head -1; }
[ "$(appid main)" = "$(appid "$BASE")" ]
git diff --name-only "$BASE" marketplace/listing | tee "$TMPDIR/mp-diff.txt"
[ "$(cat "$TMPDIR/mp-diff.txt")" = "manifest.yml" ]
[ -n "$(appid marketplace/listing)" ] && [ "$(appid marketplace/listing)" != "$(appid main)" ]
test -f docs/outreach/marketplace-listing.md
```

## Handoff → M4-04 (Marketplace write-up, if chosen), M4-CLEANUP

Comment with the decision, the copy's app ID location (`.dev-refs.md`), the listing reference and
status. If not chosen, the closing comment says so for M4-04 and M4-CLEANUP.
