# Migration race on a fresh install: inline retry (M4-10)

App version: **12.24.0** (development, deployed 2026-12-17 02:31 UTC from branch `feat/m4-10-migration-race-retry-inline-17-12-2026`, commits `353c77e`..`702367b`). The Validation Gate's own `forge deploy` then made **12.25.0** (same code plus this file); its `forge logs --since 15m` had no `migrations_run` error line either.

Decision: [ADR-0023 amendment, 2026-12-17](../adr/0023-migrations-on-lifecycle.md). Origin: BL-01 7778554576 (M3-GATE run 2, 12.11.0: `ERROR migrations_run code=ForgeSQLError state=error` on a fresh install).

## What changed

When the migration runner rejects, the call that started the run waits once (500 ms to 1.5 s, uniform jitter) and runs the idempotent runner again. A retry that succeeds settles `ready` and logs one line:

```json
{"level":"warn","event":"migrations_run","state":"retried","code":"ForgeSQLError","applied":[…],"ms":…,"trigger":"sample","component":"migrationRunner"}
```

Only a retry that fails too logs `{"level":"error","event":"migrations_run","state":"error",…}`, once, and the failure is kept for `retryAfterMs` (30 s).

## Simulated race (the proof this ticket relies on)

`src/adapters/sql/migrate.concurrency.test.ts`, "two concurrent first calls on an empty database (M4-10)": two `ensureMigrated` calls with different memo keys (two containers), each with its own real `@forge/sql` `MigrationRunner`, over one shared SQLite database (`__migrations` plus a table catalogue). Container B's first CREATE fails with a Forge-shaped duplicate-object error (`ForgeSQLAPIError`, `ER_TABLE_EXISTS_ERROR` 1050), exactly once. Result: both calls end `ready`, the schema is complete, a third run applies nothing, and the sink holds one `info ready` line (adminHealth) and one `warn retried code=ForgeSQLError` line (sample), no `error` line. A control test shows the same stand-in makes B fail without the retry.

Run: `npx vitest run src/adapters/sql/migrate` → 2 files, 32 tests passed (2026-12-17).

## Live, on the dev site

### Upgrade to 12.24.0 (existing installation, not fresh)

After `forge deploy -e development` (minor version, applied to the installation without `forge install --upgrade`), the admin page was opened. Three resolvers started migrations concurrently in separate invocations; `forge logs -e development --since 15m -n 2000` (40 lines):

```
02:32:39.369Z {"level":"info","event":"migrations_run","state":"ready","trigger":"sample","component":"migrationRunner","ms":138,"applied":[]}
02:32:39.506Z {"level":"info","event":"migrations_run","state":"ready","trigger":"adminHealth","component":"migrationRunner","ms":156,"applied":[]}
02:32:39.506Z {"level":"info","event":"migrations_run","state":"ready","trigger":"twg.status","component":"migrationRunner","ms":178,"applied":[]}
```

`grep -E '"level":"error".*migrations_run|ERROR.*migrations_run'` → no match. This shows the new code runs live and the normal path is unchanged; it does not exercise the race, because every step was already applied.

### Fresh install (pending: owner/manager decision)

The race only happens on an empty database, which needs an uninstall of the development app on the dev site and a reinstall. That uninstall runs the M3-07 cleanup and purges the current demo state (TROD v2 approved, demo item TROD-51, TRODJR Task v1 approved, sample workspace), and the owner must redo Expose tools (P-15) and the Teamwork Graph connection (P-17). It was not done in this ticket. When it is done:

1. Remove the sample (admin page), then `forge uninstall --site <dev site> --product jira -e development --non-interactive`.
2. `forge install --site <dev site> --product jira -e development --non-interactive`.
3. Open the admin page and the sample page at once, before the `installed` event (45 to 65 s later).
4. `forge logs -e development --since 15m -n 2000`: expect no `ERROR migrations_run`, and either one `ready` plus one `retried`, or a single run. Record the lines here.

### Fresh install through the installation link (M4-GATE, 2026-12-19): FAIL

Production **5.2.0** (= `v1.0.0`), the judged version. Sample removed from the admin page (12:43 UTC), Trodden uninstalled in Atlassian Administration → Apps → Sites → the dev site → Connected apps (12:45, data purged), then installed through the installation link in `JUDGES.md`, Jira only (installation `69a7dab0-…`, listed at 12:47:35). The admin page was opened at 12:47:52, before the `installed` event. Three resolvers started migrations at once on the empty database, and each run failed **after its inline retry**. `forge logs -e production --since 15m -n 2000 | grep -E '"level":"error".*migrations_run|ERROR.*migrations_run'` found three lines:

```
12:47:55.992Z {"level":"error","event":"migrations_run","code":"ForgeSQLError","state":"error","trigger":"adminHealth","component":"migrationRunner","ms":2223}
12:47:56.061Z {"level":"error","event":"migrations_run","code":"ForgeSQLError","state":"error","trigger":"twg.status","component":"migrationRunner","ms":2752}
12:47:57.762Z {"level":"error","event":"migrations_run","code":"ForgeSQLError","state":"error","trigger":"sample","component":"migrationRunner","ms":4731}
```

No `state=retried` line. `sample.status` answered `setting_up` for 30 s (`retryAfterMs`), then:

```
12:48:29.439Z {"level":"info","event":"migrations_run","state":"ready","trigger":"sample","component":"migrationRunner","ms":1391,"applied":["v018_sop_mapping","v019_sop_decision","v020_run_suggestion","v021_suggestion_decision"]}
12:48:50.209Z {"level":"info","event":"migrations_run","state":"ready","trigger":"avi:forge:installed:app","component":"migrationRunner","ms":260,"applied":[]}
```

So the failed runs had applied `v000`…`v017` between them, and the schema completed 37 s after the first call. On screen: **Setting up…** in the sample block, and red **Couldn't load health** and **Couldn't load the Teamwork Graph status** panels, which stayed red after the schema was ready until **Try again** was clicked in each; then Health showed "No runs yet" and Teamwork Graph "Not connected". The rest of the storyboard then ran normally on this install. With three concurrent first calls, one inline retry (0.5–1.5 s jitter) collided again in every call; the simulated race in `migrate.concurrency.test.ts` covers two calls with one failure only. Screenshots: `.review/M4-GATE/04b-admin-first-load.jpg`, `04c-admin-after-recovery-health-error-sticky.jpg`, `04d-health-ready-after-try-again.jpg` (gitignored).
