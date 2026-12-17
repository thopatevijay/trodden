---
title: "M4-11 · Teamwork Graph audience re-list only on an access change (new ADR), then re-measure points"
milestone: "M4 · Submission"
labels: ["backend", "infra"]
blocked_by: ["M3-GATE"]
estimate: "5h"
resources: ["DEV_SITE"]
needs: ["P-01", "P-02", "P-05", "P-10", "P-11", "P-12", "P-13", "P-14", "P-17"]
---

## Context

Jira's points budget is the binding shared limit: 65,000 points per hour per app
([ADR-0020](../../docs/adr/0020-scaling-in-points.md), architecture §11). The re-measure after the
design response ("Measured after the design response", 2026-12-15, app 12.6.0) found that the M3-06
hourly Teamwork Graph sweep is now **the largest points cost** (BL-01 7741898776):
- Every hour it re-lists the audience of each published version: about 84 points lean and 86 with
  authors, per version.
- 79 of those points are one `user/permission/search` that returns every user on the site (39 on
  the dev site, 2 points each).
- That is 20,640 points per site per day today, and 41,280 at steady state (20 published
  procedures). The site total is then 60,280: 25 sites at an even spread, 5 at a 5× peak.
- It grows with the number of site users.

The owner decided on 2026-12-17 to **fix it now**, with its own ADR: re-list only when the
permission scheme, project roles or group membership change. Then re-measure ADR-0020 (BL-01
comment 7790218580). Correctness stays: Teamwork Graph objects carry principals that mirror the
project's BROWSE grants ([ADR-0025](../../docs/adr/0025-teamwork-graph-principals.md)), so an
access change must still republish.

The same decision routes two more ADR-0020 follow-ups to the README's scaling section (M4-02):
- BL-01 7692797060: UI resolvers and the `sop-map` consumer are unmetered
- BL-01 7763259928: the team-field changelog cost

## Scope

1. **A new ADR first: `docs/adr/0034-twg-audience-relist-on-change.md`.** Take the next free number;
   check `docs/adr/` and open PRs at start, and renumber if 0034 is taken. It decides:
   - **The change signal.** Candidates to weigh, each with its points cost per hour per version:
     - a cheap fingerprint of the project's permission scheme and its BROWSE grants (scheme ID +
       grant holders) and of the project roles' actors
     - a Forge product event trigger where one exists for the change (verify the event names in
       the Forge docs; never assume)
     - group-membership change detection for groups that hold BROWSE
   - **The staleness bound for each change type**: scheme or grant edit, role actor change, group
     membership change, user deactivated, and a new user who can browse. Where a change type has
     no cheap signal, the ADR states the bounded backstop (for example a full re-list every N
     hours) and why it is acceptable under ADR-0025, or keeps the hourly re-list for that case.
   - **Where the fingerprint lives.** Forge SQL as an append-only row, or KVS; no
     multi-statement transactions ([ADR-0004](../../docs/adr/0004-append-only-consistency.md)).
   - **The interaction with Retry, `onConnectionChange` and a new approval.** Those still publish
     with a fresh audience.
   - Add the decision row to `docs/architecture.md` §3, and update §11's next-lever sentence.
2. **Code** (the Teamwork Graph sweep in the hourly reconciler and `twg-publish`;
   `src/adapters/jira/browse.ts`; `src/domain/delivery/principals.ts`). The domain decides
   "re-list or skip" from the stored fingerprint and the new one, purely (no `@forge/*` in
   `src/domain`). The adapter does the cheap reads.
   - A skipped version costs only the signal's points.
   - A changed signal re-lists and republishes, as today.
   - Every outbound call keeps its timeout, and a 429 still requeues honouring `Retry-After`.
   - The `jira_call` points logging stays on every call.
3. **Tests.** Recorded real responses in `fixtures/jira/` (record the new cheap read on the dev
   site). Cover each case:
   - no change → no `user/permission/search` call
   - a scheme or grant change → re-list and republish
   - a role actor change → re-list
   - each backstop the ADR chose → re-list when due
   - a fingerprint row that fails to write → re-list next pass (safe default)
   - consumers stay idempotent
4. **Live correctness check on the dev site** (with the Teamwork Graph connection, P-17).
   Publish v1, then run two sweeps with no change: no re-list. Change one access input the ADR
   covers (for example add or remove a group's BROWSE grant on the sample project, using the test
   principals, P-18 if present), then run a sweep: it re-lists and the object's principals change.
   Revert the change afterwards.
5. **Re-measure.** Run M3-11's flow with `scripts/load/points-report.mjs`, the same flows and §1
   assumptions as "Measured after the design response". Then:
   - write `docs/evidence/points-load-test-v3.json`
   - add a dated **"Measured after the Teamwork Graph re-list change"** section to ADR-0020, with
     the old/new table and the sites-per-hour figures
   - make `node scripts/load/points-report.mjs --check docs/evidence/points-load-test-v3.json
     docs/adr/0020-scaling-in-points.md` reproduce it
   - update architecture §11's figures to the new measurement
   - live LLM spend is not expected: run discovery with suggestions off, or reuse the sample
6. **README routing (M4-02).** Post on M4-02's issue the measured figures and these two items for
   its scaling or limits section, and update both BL-01 entries to say so:
   - BL-01 7692797060: UI resolvers and `sop-map` are unmetered, so the per-site figure leaves UI
     reads out
   - BL-01 7763259928: a team field adds its changelog history (TRODJR: +300 points per discovery
     of 60 cases)

## Out of scope

- Metering the UI resolvers (7692797060; README note only)
- Re-measuring discovery with a team field at 500 cases (7763259928; README note only)
- Changing what principals are published (ADR-0025 stays)
- Applying for the per-tenant points tier (owner)

## Acceptance Criteria

- [ ] The new ADR is merged in this PR before the dependent code (same PR, the ADR commit first).
      It names the change signal, each change type's staleness bound, the fingerprint store, and
      the cost per version per hour. architecture §3 and §11 are updated
- [ ] Unit tests, on recorded fixtures: no change → no `user/permission/search`; each covered
      change → re-list and republish; a failed fingerprint write → re-list next pass
- [ ] Live on the dev site: two no-change sweeps make no `user/permission/search` call
      (`jira_call` lines), and one access change re-lists and changes the published principals
      (evidence in `docs/evidence/teamwork-graph-relist.md`, with the app version; the change is
      reverted)
- [ ] ADR-0020 has a dated measured section with the Teamwork Graph sweep row and the per-site
      totals. `node scripts/load/points-report.mjs --check docs/evidence/points-load-test-v3.json
      docs/adr/0020-scaling-in-points.md` exits 0
- [ ] No live LLM spend beyond the daily cap (none expected); `docs/budget.md` unchanged or
      updated if any was spent
- [ ] M4-02's issue has the comment with the new figures, 7692797060 and 7763259928. BL-01
      7741898776 is updated to "fixed in #<PR>", and the other two to "routed to M4-02 README"
- [ ] `./scripts/landing-checks.sh --fast` passes

## Deliverables

- `docs/adr/0034-twg-audience-relist-on-change.md` (or the next free number)
- the sweep, adapter and domain changes, with tests and the new fixtures in `fixtures/jira/`
- `docs/evidence/teamwork-graph-relist.md`
- `docs/evidence/points-load-test-v3.json`, the new ADR-0020 section, architecture §3 and §11
- the M4-02 handoff comment

## Validation Gate

```bash
set -euo pipefail
python3 scripts/check-prereqs.py --ticket M4-11
ls docs/adr/ | grep -iE '^00[0-9]{2}-twg-audience-relist'
npx vitest run src/domain/delivery src/adapters/jira src/handlers/triggers src/handlers/consumers
npm run typecheck
npm run lint
forge deploy -e development --non-interactive
forge install --upgrade --site "$FORGE_DEV_SITE" --product jira -e development --non-interactive
# after two hourly sweeps without change, one access change + sweep, and the load flows:
forge logs -e development --since 4h -n 5000 > "$TMPDIR/m4-11-logs.txt"   # -n: the CLI default is 20 lines
node scripts/load/points-report.mjs "$TMPDIR/m4-11-logs.txt" --out docs/evidence/points-load-test-v3.json
node scripts/load/points-report.mjs --check docs/evidence/points-load-test-v3.json docs/adr/0020-scaling-in-points.md
grep -n 'Measured after the Teamwork Graph re-list change' docs/adr/0020-scaling-in-points.md
grep -n 'App version' docs/evidence/teamwork-graph-relist.md
./scripts/landing-checks.sh --fast
```

## Handoff → M4-02 (README scaling section: new figures, 7692797060, 7763259928), M4-06, M4-GATE

Comment with the ADR number, the change signal chosen, the old and new points per site per day,
and the sites-per-hour figures.
