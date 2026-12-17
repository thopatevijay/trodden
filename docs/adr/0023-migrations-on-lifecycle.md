# 0023. Migrations on install, upgrade and first use

Status: accepted (2026-12-12, /kickoff Approval 2)

## Context

A resolver can run before migrations finish.

## Decision

Call the idempotent `migrationRunner.run()` from the installed/upgraded lifecycle trigger, and lazily on first use (cached per invocation). The UI shows "Setting up…" until it is ready.

## Alternatives rejected

Manual migration step.

## Consequences

None.

## Amendment (2026-12-17, M4-10): the losing first call retries once inline

**Context.** Concurrent first calls can race. On a fresh install (M3-GATE run 2, 12.11.0, 2026-12-16; BL-01 7778554576) `adminHealth` and `sample.status` started migrations at the same moment, in two containers, on an empty database. One applied all 22 steps; the other's runner rejected (`ForgeSQLError`), logged `ERROR migrations_run`, and that container kept the failure for 30 s, answering `setting_up` although the schema was already complete.

**Decision (owner, 2026-12-17).** `ensureMigrated` uses an inline retry: when the runner rejects, the call that started the run waits once and retries once, straight away, instead of logging an error.

- The wait is short and bounded: 500 ms to 1.5 s with uniform jitter (`retryWaitMs()`, `RETRY_WAIT_MIN_MS` / `RETRY_WAIT_MAX_MS` in `src/adapters/sql/migrate.ts`). The jitter keeps two losers from colliding again.
- The retry is safe: every step is an `IF NOT EXISTS`-guarded CREATE TABLE, and the runner skips steps already recorded in `__migrations`, so a second run that completes is the correct recovery (Forge SQL has no multi-statement transactions, ADR-0004).
- A retry that succeeds settles `ready` and logs one `warn` line, `migrations_run state=retried`, carrying the first error's `code`. No `error` line is written.
- Only a failure of the retry is an `error`: it is logged once at `error` and kept for `retryAfterMs` (30 s) as before.
- Budget: callers never wait past their `waitMs` (they answer `pending` and the run settles in the background), so the retry cannot push a resolver past 25 s. The worst case of the run itself is one failure + at most 1.5 s + one retry; with runs measured at 3 to 7 s live, that is about 15.5 s, inside a resolver's 25 s. A page's `PAGE_WAIT_MS` behaviour is unchanged: it still answers `pending` after 1.5 s and polls.
- Unchanged: the `fresh` lifecycle path, the per-installation memo, and the `pending`-after-`waitMs` answer.

**Rejected.** A guarded lock row in `app_meta` (BL-01's suggestion): more moving parts for a race the idempotent runner already survives.
