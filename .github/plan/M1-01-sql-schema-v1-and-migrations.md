---
title: "M1-01 · SQL schema v1 and migrations (procedures, versions, runs, aggregates, checks, alerts, audit)"
milestone: "M1 · Walking Skeleton"
labels: ["backend", "critical"]
blocked_by: ["M0-08"]
estimate: "3h"
resources: []
needs: ["P-01"]
---

## Context

Forge SQL is the system of record ([ADR-0003](../../docs/adr/0003-forge-sql-system-of-record.md)).
It runs one statement per call, so correctness comes from append-only rows, UNIQUE keys and
guarded `INSERT … SELECT`, never multi-statement transactions
([ADR-0004](../../docs/adr/0004-append-only-consistency.md), [ADR-0006](../../docs/adr/0006-idempotency-keys.md)).
Every later ticket writes to these tables, so the keys must be right from v1: a wrong UNIQUE key
here becomes a forked approval or a duplicated drift alert in M2 and M3.

Migrations run from the install/upgrade lifecycle trigger **and** lazily on first use, because a
resolver can run before the lifecycle event finishes ([ADR-0023](../../docs/adr/0023-migrations-on-lifecycle.md)).
Rubric: Technological Implementation (a schema that makes approvals impossible to fork is a
visible engineering choice in the README and judges' guide).

**Reserved words.** Forge SQL is MySQL-compatible (TiDB). `PROCEDURE` and `CHECK` are reserved
words, so the tables named `procedure` and `check` in `docs/architecture.md` §5 are created as
`work_procedure` and `conformance_check`. Update §5 in the same PR so the spec matches the code.

## Scope

1. **Migrations** in `src/adapters/sql/migrations.ts`: an ordered, append-only list of named
   steps (`v001_work_procedure`, `v002_run`, …), each one `CREATE TABLE IF NOT EXISTS` or
   `CREATE INDEX` statement, registered with `migrationRunner.enqueue(name, ddl)` from `@forge/sql`.
   A migration, once merged, is never edited; changes are new steps.
2. **Tables** (column names snake_case; IDs are Jira IDs as `VARCHAR(32)`, never names, per
   [ADR-0024](../../docs/adr/0024-stable-ids.md); account IDs only, no emails, per
   [ADR-0026](../../docs/adr/0026-privacy-and-retention.md)):

   | Table | Key and columns |
   |---|---|
   | `work_procedure` | `id` PK; `project_id`, `issue_type_id` UNIQUE together; `owner_account_id` NULL; `created_by`, `created_at`; `retired_at` NULL |
   | `run` | `id` PK; `procedure_id` (indexed); `state` (`queued`,`collecting`,`mining`,`labelling`,`drafted`,`failed`); `step`; `created_at`, `updated_at`; `collect_ms`, `mine_ms`, `label_ms`; `cases_n`; `llm_calls`, `tokens_in`, `tokens_out`; `error_code`, `error_detail` (≤ 500 chars); `started_by` |
   | `run_active` | `procedure_id` PK (the at-most-one-active-run lock); `run_id`; `created_at` |
   | `run_result` | `run_id` PK; `result_json` (graph, variants, draft steps with evidence keys); `created_at` |
   | `version` | `id` PK; `procedure_id`, `n` UNIQUE together; `steps_json`; `approved_by`, `approved_at`; `from_cases`; `run_id`; `base_n`; `twg_status` (`pending`,`done`,`failed`,`not_published`), `twg_reason` NULL |
   | `conformance_check` | `id` PK; `issue_id`, `resolved_at`, `version_n` UNIQUE together; `procedure_id` (indexed with `resolved_at`); `verdict`; `deviations_json`; `created_at` |
   | `drift_alert` | `id` PK; `procedure_id`, `version_n`, `deviation_key`, `window_end` UNIQUE together; `k`, `window_n`; `state` derived from `resolution` NULL; `resolved_by`, `resolved_at` |
   | `audit` | `id` PK; `idem_key` UNIQUE; `kind` (`approval`,`drift_decision`,`publication`,`agent_read`,…); `procedure_id` NULL; `version_n` NULL; `actor_account_id`; `data_json`; `created_at` (indexed with `kind` for the 90-day expiry) |

   Indexes for the core queries named in [ADR-0003](../../docs/adr/0003-forge-sql-system-of-record.md):
   current version (`version(procedure_id, n)` is the UNIQUE key), recent runs
   (`run(created_at)`), rolling drift window (`conformance_check(procedure_id, resolved_at)`),
   pending publications (`version(twg_status)`).
3. **Runner**: `src/adapters/sql/migrate.ts` exports `ensureMigrated()`, which calls
   `migrationRunner.run()` once per invocation (memoised promise) and returns `ready | pending | error`.
4. **Lifecycle**: `src/handlers/lifecycle.ts` handles `avi:forge:installed:app` and
   `avi:forge:upgraded:app` by calling `ensureMigrated()`; the `trigger` and `function` entries and
   the `sql` module go in `manifest.yml`.
5. **SQL client**: `src/adapters/sql/client.ts`: a thin typed wrapper over `sql.prepare(...).bindParams(...).execute()`
   with a per-call timeout and one error type (`SqlError { code, statement }`, never the bound values).
   Repository functions per table belong to the tickets that use them, not here.
6. Update `docs/architecture.md` §5 with the two renamed tables.

## Out of scope

- `sop` and `sample` tables: added as new migration steps by M3-01 and M2-04
- Repository functions (run, version, audit writers): M1-03, M1-05, M2-08 and later
- KVS keys (token counter, lease, settings): M2-03, M2-06, M3-07
- Retention jobs (M3-07) and uninstall purge (M3-07)

## Acceptance Criteria

- [ ] `npx vitest run src/adapters/sql` passes, including a schema test that parses every DDL step
      and asserts: each table has a primary key; the UNIQUE keys listed in Scope exist exactly;
      every statement is `IF NOT EXISTS`-guarded; no table or column uses a MySQL reserved word
      unquoted (`procedure`, `check`, `order`, `key`, `index`, `group`)
- [ ] The test asserts the migration list is append-only: names are unique, ordered, and the first
      N names match the committed snapshot `src/adapters/sql/__snapshots__/migrations.snap`
- [ ] `ensureMigrated()` calls `migrationRunner.run()` at most once per invocation (unit test with
      an injected runner)
- [ ] No column stores an email or a status/issue-type name (grep check in the Validation Gate)
- [ ] `manifest.yml` declares the `sql` module and the lifecycle trigger; `node scripts/validate-manifest.mjs` passes
- [ ] `docs/architecture.md` §5 names `work_procedure` and `conformance_check`
- [ ] `npm run typecheck`, `npm run lint` and `./scripts/landing-checks.sh --fast` pass

## Deliverables

- `src/adapters/sql/migrations.ts`, `src/adapters/sql/migrate.ts`, `src/adapters/sql/client.ts`
- `src/adapters/sql/migrations.test.ts`, `src/adapters/sql/__snapshots__/migrations.snap`
- `src/handlers/lifecycle.ts`
- `manifest.yml` (sql module, lifecycle trigger)
- `docs/architecture.md` §5 (table names)

## Validation Gate

```bash
set -euo pipefail
npx vitest run src/adapters/sql
npm run typecheck
npm run lint
node scripts/validate-manifest.mjs
# no email or name columns (ADR-0024, ADR-0026)
! grep -niE "email|status_name|issue_type_name" src/adapters/sql/migrations.ts
# reserved words are not used as table names
! grep -nE "CREATE TABLE IF NOT EXISTS (\`)?(procedure|check)(\`)? " src/adapters/sql/migrations.ts
grep -q "work_procedure" docs/architecture.md && grep -q "conformance_check" docs/architecture.md
grep -nE "avi:forge:(installed|upgraded):app" manifest.yml
./scripts/landing-checks.sh --fast
```

## Handoff → M1-03, M1-04, M1-05, M2-03, M2-08, M3-03, M3-04, M3-06, M3-07

Comment: the final table and column list, the migration names, `ensureMigrated()`'s return
contract (the UI shows "Setting up…" on `pending`), and the two renamed tables. M1-03 is the first
ticket to run these migrations on a live site; M2-04 and M3-01 add `sample` and `sop` as new steps.
