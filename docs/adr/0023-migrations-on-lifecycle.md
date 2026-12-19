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

## Amendment (2026-12-19, v1.0.1, M4-GATE #51): bounded backoff until a deadline, and the admin panels recover by themselves

**Context.** The M4-GATE fresh install of production 5.2.0 (2026-12-19) raced **three** first calls, `adminHealth`, `twg.status` and `sample.status`, in three containers on an empty database. All three logged `{"level":"error","event":"migrations_run","code":"ForgeSQLError","state":"error"}` (ms = 2223, 2752, 4731), so the M4-10 single inline retry failed in every one of them and no `retried` line was written. Together they had still applied v000..v017: the lone `sample.status` run 30 s later applied only v018..v021, and the `installed` trigger at 12:48:50 applied nothing. Every run made progress and then failed partway, and one retry was not enough while two other runners were still issuing DDL. Each container kept its failure for `retryAfterMs` (30 s). The Health and Teamwork Graph panels showed a red error until the user clicked Try again, because neither panel retries an `error` answer, and the Teamwork Graph block does not poll `setting_up` either.

The log carries only the error's class name. Every `@forge/sql` error, `MigrationExecutionError` and `ForgeSQLAPIError` included, has the class name `ForgeSQLError`, and the logger's allow-list keeps no message text (ADR-0015). So the exact database error is not known. The timeline above (concurrent DDL from three runners, each failing partway, a lone run succeeding) is what the design has to survive. It doesn't depend on which DDL error it was.

**Decision.**

1. **A bounded retry loop with exponential backoff replaces the single retry** in `ensureMigrated` (`src/adapters/sql/migrate.ts`). When the runner rejects, the run waits `retryWaitMs(random, attempt)` and runs the idempotent runner again. Each attempt resumes from the steps already recorded in `__migrations`.
   - Wait before retry *n*: uniform jitter in [0.5 s × 2^(n-1), 1.5 s × 2^(n-1)], capped at `RETRY_WAIT_MAX_MS` (4 s). That gives 0.5 to 1.5 s, then 1 to 3 s, then 2 to 4 s, then 4 s. The jitter spreads the runners out, so one of them soon runs alone.
   - At most `RUN_ATTEMPTS` (8) attempts. No attempt starts after `RUN_BUDGET_MS` (15 s) from the run's start, and the wait before the last one is cut to what is left of the budget, not skipped. With the slowest full run measured live (7 s), the run settles within 22 s, inside a resolver's 25 s.
   - Why the budget and not one more retry: while runners overlap, none of them finishes alone. One runner's no-op `CREATE TABLE IF NOT EXISTS __migrations` (the runner's own first statement) can land between another's steps and fail it, so they leapfrog. The group still applies one step after another, and in the stand-in it finishes 1.1 to 1.5 times later than a lone run would. A runner that keeps retrying until then finds the schema complete, and its next attempt applies nothing and settles `ready`.
   - Callers never wait past their `waitMs`. While the run is still retrying they answer `pending` (the UI shows "Setting up…" and polls), and a later call in the same container joins the same run.
2. **Logging.** A run that needed retries logs one `warn` line, `state=retried`, with the first error's `code` and `attempt` (how many attempts it took). Only a run that exhausts the loop logs an `error` line, once. Both lines also carry the error's allow-listed diagnostics: `migration` (the step's ID), `sqlCode` (the Forge SQL API code, e.g. `SQL_EXECUTION_ERROR`), `dbCode` (the database's error code when the API reports one) and `httpStatus`. These are our own DDL IDs and error codes, never message text. The next collision can then be told apart in the log.
3. **The admin panels recover by themselves.**
   - The Health panel and the Teamwork Graph block retry an `error` answer, or a failed call, automatically: up to 5 times, waiting 2, 4, 8, 16 and 16 s. That covers a run that exhausts its loop, the 30 s `retryAfterMs`, and the next run. During those retries they show their loading state, not the red error.
   - The Teamwork Graph block now polls `setting_up` every 2 s, as the Health panel already does.
   - Only when the automatic retries run out do they show the error with Try again, and Try again starts a fresh set of automatic retries.

**Unchanged.** The per-installation memo, the `fresh` lifecycle path, `PAGE_WAIT_MS`, `DEFAULT_WAIT_MS` and `DEFAULT_RETRY_AFTER_MS` (30 s) are unchanged, as are the `pending`/`ready`/`error` contract and every resolver's response shape.

**Rejected.**
- *A leader lock row* (a UNIQUE `INSERT … SELECT` in a lock table, others answer `pending`). It needs a table that exists before migrations run, an expiry for a crashed holder, and a second code path. It also does not help if the failure is a DDL rate limit and not contention. Backoff covers both.
- *Mapping `error` to `pending` in the resolvers.* That would hide a real, persistent failure behind a "Setting up…" that never ends.
- *Lowering `retryAfterMs`.* With the loop, an exhausted run is rare, and the panels' automatic retries outlast the 30 s window anyway.

**Proof.** `src/adapters/sql/migrate.concurrency.test.ts`, "three concurrent first calls on an empty database (M4-GATE #51, v1.0.1)". It runs three real `MigrationRunner` instances over one shared SQLite database, where a CREATE that arrives while another runner's CREATE is executing fails with a real `ForgeSQLAPIError`. Before the fix: `[ 'ready', 'error', 'error' ]`. After: all `ready`, no `error` line. UI: `AdminHealth.test.tsx` and `TwgBlock.test.tsx`, "recovers by itself". Evidence: `docs/evidence/migration-race.md`.
