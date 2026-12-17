---
title: "M4-08 · Admin Teamwork Graph status block: connection state, published/pending/failed counts, Retry"
milestone: "M4 · Submission"
labels: ["frontend", "backend"]
blocked_by: ["M3-GATE"]
estimate: "3h"
resources: ["DEV_SITE"]
needs: ["P-01", "P-02", "P-08", "P-11", "P-12", "P-13", "P-14", "P-17"]
---

## Context

Storyboard 3:40 (PROJECT.md §2, `docs/design/screens/admin.md` "3:40") shows the bonus modules on
screen, including "the Teamwork Graph connection status … in the health panel". M3-06 shipped:
- the history chip and Retry (`twg.retry`)
- the how-to-connect help
- a pending-publication count on the health panel (`src/adapters/sql/runs.ts`)

It did **not** ship the admin page's Teamwork Graph block from admin.md's right rail ("Teamwork
Graph · [Not connected] · How to connect", copy `admin.twg.*`). `admin.twg.step3` also tells the
admin to "press Retry under Pending publications", and no such Retry exists on the admin page
(BL-01 7692993890; 7693190743 item 7). The owner decided on 2026-12-17 to **build it** (BL-01
comment 7790218580).

Architecture §9 lists the degradation "Teamwork Graph not connected → shows 'Not connected: how to
connect'". The health panel "shows recent runs, failures, today's spend and pending publications".
[ADR-0025](../../docs/adr/0025-teamwork-graph-principals.md) covers principals and the
`not_published` reasons. Publication is eventual and best effort, reconciled hourly
([ADR-0005](../../docs/adr/0005-async-pipeline.md)).

The same decision settles BL-01 7693044622: a history "Agent reads" section is **accepted / not
needed**, because the issue panel already shows the agent-read line. Storyboard 2:15 is reworded to
match, here.

## Scope

**Backend (`adminHealth` payload or a sibling `twg.status` resolver, site admin as the user,
[ADR-0011](../../docs/adr/0011-authorization.md))**
- Connection state from the stored connection ID (`src/adapters/graph/connection.ts`):
  `connected` or `not_connected`. Read it only; never call Teamwork Graph to find out.
- Counts over each procedure's current version (the same "latest version, not retired" filter as
  the pending count in `runs.ts`):
  - `published` (`done`)
  - `pending` (`pending`, plus `not_published` with reason `not_connected`)
  - `failed` (`failed`, plus `not_published` with any other reason, for example unmappable
    principals)
- One SQL read. The resolver stays within its 25 s budget, with no Jira call.

**Retry all (`twg.retryAll`, site admin only)**
- Enqueues the existing publish consumer for every current version that is pending or failed. The
  consumer carries IDs only and is idempotent (`externalId` upsert,
  [ADR-0006](../../docs/adr/0006-idempotency-keys.md)).
- It refuses with a clear reason when not connected.
- A repeat click while jobs are queued does not double the work. The consumer's upsert makes a
  repeat harmless; the button shows the queued state until the counts change.
- It reuses M3-06's per-version `twg.retry` logic. No second publishing path.

**UI (admin page right rail, under the health panel, per admin.md)**
- The block's states:
  - Not connected: `status.notConnected`, `admin.twg.notConnected.body`, the `admin.twg.howTo`
    disclosure with steps 1 to 3
  - Connected: `status.connected`, `admin.twg.connected.body`
  - Loading: a skeleton at the loaded height
  - Error: an error block with `common.retry`; the rest of the page still works (admin.md
    "Partial")
- The counts row: published, pending, failed. Retry sits beside them when pending + failed > 0 and
  the site is connected.
- Reword `admin.twg.step3` so it names the Retry that now exists. Update `en.json` and `copy.md`
  together.
- At 375 the block moves below settings (admin.md mobile layout).

**Storyboard and spec sync (owner decision on BL-01 7693044622)**
- PROJECT.md §2, scene 2:15: reword it so the agent-read proof is the **issue panel's** line only,
  with no history "Agent reads" section.
- `docs/design/README.md`'s storyboard row 2:15: drop `screens/history.md` as a source of the
  agent-read line.
- `docs/design/screens/history.md`'s "Agent reads (last 90 days)" section: mark it not built,
  accepted by the owner on 2026-12-17, with a pointer to the issue panel. The `history.reads.*`
  keys stay, because the issue panel uses them.
- Check that M4-03's storyboard table needs no change. It already says the issue panel; record
  that on the issue.

**Live check on the dev site**
- Not connected: the block shows the how-to and counts the versions as pending.
- After the owner creates the connection (P-17): Retry all publishes, and the counts move to
  published within the hourly sweep or at once after Retry.
- Screenshots of both states in `.review/M4-08/`. If the connection can't be made in this window,
  record "Not connected" as the live state and the connected state from tests (acceptable per
  architecture §9).

## Out of scope

- A history "Agent reads" section (accepted, not built)
- Changing the hourly audience re-list (M4-11)
- Per-version publishing UI on history (M3-06, done)
- The other admin-page polish (M4-07)

## Acceptance Criteria

- [ ] The resolver test covers every case:
  - not connected
  - connected with published, pending and failed counts
  - a retired procedure is excluded
  - a non-site-admin is refused
  - no Jira or Teamwork Graph call is made
- [ ] The `twg.retryAll` test covers every case:
  - it enqueues exactly the pending and failed current versions, carrying IDs only
  - it refuses when not connected
  - a second click enqueues nothing that would publish twice (an idempotent upsert, asserted)
- [ ] The block's not-connected, connected, loading, error and Retry (idle, queued, failed) states
      render in tests. axe reports no serious or critical violations at 375, 768 and 1440, light
      and dark
- [ ] `admin.twg.step3` names a Retry that exists; `en.json` and `copy.md` match
- [ ] PROJECT.md §2 scene 2:15, `docs/design/README.md` row 2:15 and `history.md` no longer
      promise a history "Agent reads" section (grep below). The BL-01 7693044622 status is updated
      to "accepted (owner, 2026-12-17)"
- [ ] Live on the dev site: the block shows the real connection state and counts that match
      `SELECT twg_status, COUNT(*)` over the current versions (screenshot plus the query result on
      the issue). Retry all is exercised when connected
- [ ] `ui-reviewer` returns **PASS** against `docs/design/screens/admin.md`
- [ ] BL-01 7692993890 and 7693190743 (item 7) are updated to "fixed in #<PR>"
- [ ] `./scripts/landing-checks.sh --fast` passes

## Deliverables

- the resolver change in `src/handlers/resolvers/adminHealth.ts` (or a new `twg` resolver), with
  its SQL in `src/adapters/sql/`
- `twg.retryAll`, reusing the M3-06 publish enqueue
- the block in `static/ui/src/pages/admin/`
- `en.json` and `copy.md` keys
- the PROJECT.md §2, `docs/design/README.md` and `docs/design/screens/history.md` edits
- tests

## Validation Gate

```bash
set -euo pipefail
python3 scripts/check-prereqs.py --ticket M4-08
npx vitest run src/handlers/resolvers src/adapters/sql static/ui/src/pages
npm run typecheck
npm run lint
npm run build -w static/ui
node scripts/validate-manifest.mjs
# storyboard 2:15 no longer relies on a history "Agent reads" section
! grep -nE '^\| 2:15 .*history' PROJECT.md docs/design/README.md || exit 1
grep -n 'admin.twg.step3' static/ui/src/i18n/en.json docs/design/copy.md
forge deploy -e development --non-interactive
forge install --upgrade --site "$FORGE_DEV_SITE" --product jira -e development --non-interactive
# live: open the admin page (Chrome), screenshot the block, compare with the version table
./scripts/landing-checks.sh --fast
```

## Handoff → M4-01 (the judges' guide points at the admin block for the connection), M4-03 (scene 3:40), M4-06, M4-GATE

Comment with the live state (connected or not), the counts against the query, the final
`admin.twg.step3` copy, and the reworded scene 2:15.
