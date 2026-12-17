---
title: "M4-10 · Migration race on a fresh install: the losing call retries once inline, no ERROR line"
milestone: "M4 · Submission"
labels: ["backend"]
blocked_by: ["M3-GATE"]
estimate: "2h"
resources: ["DEV_SITE"]
needs: ["P-01", "P-02", "P-11", "P-12", "P-13", "P-14"]
---

## Context

The M3-GATE run 2 saw this on a fresh install (app 12.11.0, 2026-12-16; BL-01 7778554576).
`adminHealth` and `sample.status` started migrations at the same moment, in two containers, on an
empty database:
- one applied all 22 migrations (`migrations_run state=ready`)
- the other logged `ERROR migrations_run code=ForgeSQLError state=error` and returned
  `setting_up`

The UI's poll recovered. But `ensureMigrated` (`src/adapters/sql/migrate.ts`) keeps a failure for
`DEFAULT_RETRY_AFTER_MS` (30 s) before a later call may retry. So a judge's first page load writes
an ERROR line to the logs, and that container answers `setting_up` for up to 30 s, even though the
other container has already finished.

The owner decided on 2026-12-17 to **retry inline**: the losing call retries once straight away,
after a short bounded wait, instead of logging an error. Note it in ADR-0023 and update the retry
tests (BL-01 comment 7790218580).

[ADR-0023](../../docs/adr/0023-migrations-on-lifecycle.md) runs migrations on install, upgrade and
first use. Every step is an `IF NOT EXISTS`-guarded CREATE TABLE
(`migrate.concurrency.test.ts`). Forge SQL has no multi-statement transactions
([ADR-0004](../../docs/adr/0004-append-only-consistency.md)), so a second run that completes is
the correct recovery.

## Scope

1. **ADR first.** Add a dated amendment to ADR-0023, before the code. It covers:
   - concurrent first calls can race
   - the losing runner's error is retried once inline, after a short bounded wait (for example
     500 ms to 1.5 s with jitter, inside a resolver's 25 s budget and the page's `PAGE_WAIT_MS`
     behaviour)
   - the retry logs at `info` or `warn` (`migrations_run state=retried`), not `error`
   - only a failure of the retry is an `error`, and it is kept for `retryAfterMs` as today
2. **Code (`src/adapters/sql/migrate.ts`, `start()`).** When the runner rejects:
   - wait once (bounded, jittered)
   - re-run the runner, which is idempotent: already-applied steps are skipped
   - if the retry succeeds: settle `ready`, log the first error's code at `warn` as
     `state=retried`, and log no `error` line
   - if it fails: keep today's behaviour (`error`, the `failedAt` memo, the 30 s retry window)
   - keep the `fresh` (lifecycle trigger) path, the per-installation memo, and the
     `pending`-after-`waitMs` answer unchanged
3. **Tests.**
   - A new concurrency test simulates **two concurrent first calls on an empty DB**: two memo keys
     or two module instances (two containers) over one shared SQLite-backed runner. The first
     `CREATE` from the second runner fails the way Forge SQL fails on a race (a duplicate-object
     error), then succeeds on retry. Both calls end `ready`, and the sink holds no `error` line.
   - A retry that also fails → `error`, logged once at `error`, and the memo is kept for
     `retryAfterMs`.
   - Update the tests that pin the 30 s retry (`migrations.test.ts`, and any other that asserts
     the first failure is an `error` or that `DEFAULT_RETRY_AFTER_MS` applies after one failure),
     so they assert the new single inline retry first.
4. **Live proof (a fresh install on the dev site).**
   - Remove the sample and uninstall (data purged, ADR-0026), then `forge install`.
   - Open the admin page and the sample page at once, so `adminHealth` and `sample.status` both
     start migrations, before the `installed` event (which arrives about 45 to 65 s later,
     architecture §9).
   - `forge logs -n 2000` shows no `ERROR migrations_run`, and either one `ready` plus one
     `retried`/`ready`, or a single run.
   - Record it in `docs/evidence/migration-race.md` with the app version. If the race doesn't
     reproduce live in three attempts, record that, and rely on the simulated test (say so on the
     issue).

## Out of scope

- A lock row in `app_meta` (BL-01 suggested it as an option; the owner chose the inline retry)
- Changing migration content or numbering
- The UI's "Setting up…" behaviour

## Acceptance Criteria

- [ ] ADR-0023 has a dated amendment describing the inline retry, committed before or with the
      code
- [ ] `npx vitest run src/adapters/sql/migrate` passes, including the new test: two concurrent
      first calls on an empty DB both end `ready`, and no `error`-level `migrations_run` line is
      logged
- [ ] A retry that fails again ends `error`, logged once, and is kept for `retryAfterMs`
- [ ] The tests that pinned the 30 s retry after the first failure are updated, and the full suite
      passes
- [ ] The retry wait is bounded, and the worst case (one failure + wait + retry) stays inside
      the resolver budget (a test asserts the bound)
- [ ] Live, on a fresh install on the dev site: `forge logs -e development -n 2000` shows no
      `ERROR migrations_run`. Evidence is in `docs/evidence/migration-race.md`, with the app
      version
- [ ] BL-01 7778554576 is updated to "fixed in #<PR>"
- [ ] `./scripts/landing-checks.sh --fast` passes

## Deliverables

- the ADR-0023 amendment
- `src/adapters/sql/migrate.ts`
- `src/adapters/sql/migrate.concurrency.test.ts` and the updated retry tests
- `docs/evidence/migration-race.md`

## Validation Gate

```bash
set -euo pipefail
python3 scripts/check-prereqs.py --ticket M4-10
grep -niE 'inline retry|retr(y|ies) once' docs/adr/0023-migrations-on-lifecycle.md
npx vitest run src/adapters/sql src/handlers
npm run typecheck
npm run lint
forge deploy -e development --non-interactive
# fresh install: remove the sample + uninstall in the UI first (ADR-0026 purge), then
forge install --site "$FORGE_DEV_SITE" --product jira -e development --non-interactive
# open the admin page and the sample page at once (Chrome), then
forge logs -e development --since 15m -n 2000 > "$TMPDIR/m4-10-logs.txt"
! grep -E '"level":"error".*migrations_run|ERROR.*migrations_run' "$TMPDIR/m4-10-logs.txt" || exit 1
grep -n 'App version' docs/evidence/migration-race.md
./scripts/landing-checks.sh --fast
```

## Handoff → M4-01 (a judge's first load logs no ERROR), M4-06, M4-GATE (step 4 checks the logs after the fresh install)

Comment with the evidence file, whether the race reproduced live, and the log lines seen.
