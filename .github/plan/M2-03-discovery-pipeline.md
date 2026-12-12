---
title: "M2-03 · Discovery pipeline: chained checkpointed consumers, one active run, KVS lease, 429 requeue, aggregates persisted"
milestone: "M2 · Core Loop"
labels: ["backend", "critical"]
blocked_by: ["M1-03", "M2-01"]
estimate: "6h"
resources: ["DEV_SITE"]
needs: ["P-01", "P-02", "P-05", "P-08", "P-11", "P-12"]
---

## Context

"Find the procedure" must work on 30–500 real resolved items within the platform's limits. Under
**Technological Implementation**, it must not lose a run when a consumer times out, double-run on a
double click, or burn the shared Jira points budget.

M1-03 proved a naive version: a queued collect step and a naive graph. This ticket makes it the real
pipeline:
- [ADR-0005](../../docs/adr/0005-async-pipeline.md): chained consumers carrying only `run_id`,
  checkpointed in `run`; a KVS lease; a 429 response requeued with a delay that honours
  `Retry-After`
- [ADR-0006](../../docs/adr/0006-idempotency-keys.md): steps keyed by (`run_id`, `step`)
- [ADR-0004](../../docs/adr/0004-append-only-consistency.md): `run_active` UNIQUE `procedure_id`
  gives at most one active run, with no multi-statement transactions
- [ADR-0003](../../docs/adr/0003-forge-sql-system-of-record.md): only aggregates are stored, never
  raw events
- [ADR-0020](../../docs/adr/0020-scaling-in-points.md): minimal `fieldIds` and bounded JQL
- [ADR-0011](../../docs/adr/0011-authorization.md): IDs from `req.context` only

**Raw events stay in one consumer step** ([architecture §2](../../docs/architecture.md)). The
`collect` consumer therefore fetches, builds the event log and calls `buildDraft()` (M2-02) in one
invocation. It persists only `run_result` aggregates, moving `run.state` through `collecting →
mining`. `label` is a separate step that reads only the aggregates. If an invocation dies
mid-collect, the step re-runs from the start and stays idempotent.

## Scope

1. **Start** (`src/handlers/resolvers/discovery.ts`, resolver `discovery.start`):
   - Project ID and issue type ID come from `req.context.extension` and a validated work-type
     selection inside that project. Never from payload IDs alone.
   - Requires a project admin, or the procedure owner once M2-08 assigns one.
   - Creates the `procedure` row if it is absent, with a guarded insert on UNIQUE (`project_id`,
     `issue_type_id`). Only a project admin may create it.
   - Inserts `run` and `run_active` (UNIQUE `procedure_id`). A duplicate-key error on `run_active`
     returns the **existing** active `runId`, not an error.
   - Pushes `{ runId }` to `discovery-queue`.
2. **Status** (resolver `discovery.status`): run state, step, counts, error code. The UI polls it
   every 2 s. BROWSE is checked; no access returns "not found".
3. **Lease** (`src/adapters/kvs/lease.ts`): an app-wide discovery concurrency lease. It is a KVS key
   with an owner `runId` and an expiry (default 15 min), acquired through a KVS transaction with a
   condition, using the API shape M0-03/M0-04 recorded. If the lease is not acquired, the step
   requeues with a delay plus jitter. An expired lease can be taken over. The lease is released in
   `finally`.
4. **Collect consumer** (`src/handlers/consumers/discovery-collect.ts`):
   - `POST /rest/api/3/search/jql` for `project = <id> AND issuetype = <id> AND resolution IS NOT
     EMPTY ORDER BY resolved DESC`, capped at 500, with minimal `fieldIds` (status, resolutiondate
     and the attribute fields).
   - `POST /rest/api/3/changelog/bulkfetch` for the status and field histories.
   - Builds the M1-02 `EventLog` in memory and calls `buildDraft()`.
   - Writes `run_result` (graph, variants, draft steps, branch rules, evidence keys as issue IDs)
     with UNIQUE `run_id`, so a re-run is a no-op.
   - Advances `run.step` and pushes `{ runId }` for `label`.
5. **Label consumer** (`src/handlers/consumers/discovery-label.ts`): for now it marks every step
   `labelSource: "deterministic"` and moves the run to `drafted`. M2-06 plugs in the LLM here.
6. **Idempotency**: each consumer first reads `run.step`. If its step is already done, it acks and
   exits. A duplicate delivery changes nothing.
7. **429 and 5xx** (`src/adapters/jira/client.ts`, extending M1-03's adapter):
   - Every call has a timeout.
   - A 429 throws a typed `RateLimited { retryAfterSec }`. The consumer requeues `{ runId }` with
     a delay of `Retry-After` plus jitter. At most 4 attempts; then the run becomes `failed` with
     code `JIRA_RATE_LIMITED`.
   - A 5xx retries with exponential backoff and jitter.
8. **Failure**: any terminal error sets `run.state = failed` with an error code and deletes the
   `run_active` row. Deleting is the one mutation allowed on that guard row; the run row itself is
   kept. The JSON logs carry `runId` (M1-04).
9. **Timings and points**: per-step `started_at` and `finished_at`, the number of Jira calls, and
   the case count are written to `run` (M1-04 columns). `manifest.yml` gets the `discovery-queue`
   consumers (`timeoutSeconds: 900`).

## Out of scope

- LLM labels (M2-06) and the draft UI (M2-07)
- The sample project (M2-04)
- Comment fetching (M3-08), and the points load test (M3-11)

## Acceptance Criteria

- [ ] Recorded fixtures (`fixtures/jira/search-jql-*.json`, `fixtures/jira/changelog-bulkfetch-*.json`
      from M0-03) through the collect consumer, with `@forge/*` stubbed by `vi.mock` returning those recordings, produce
      a `run_result` deep-equal to `buildDraft()` on the same log
- [ ] A second `discovery.start` while a run is active returns the same `runId`, and only one
      `{runId}` is pushed (adapter test asserts one push)
- [ ] Delivering the collect event twice writes one `run_result` row and pushes one `label` event
- [ ] A recorded 429 response (M0-03 fixture, or the recorded header shape if M0-03 could not
      provoke one; say which in the PR) leads to a requeue whose delay is ≥ `Retry-After`. The
      fifth 429 leaves the run `failed` with `JIRA_RATE_LIMITED` and no `run_active` row
- [ ] A held lease makes a second run requeue, not fail. An expired lease is taken over
- [ ] A payload carrying another project's ID is ignored: the resolver uses `req.context` (unit test)
- [ ] A user without BROWSE gets "not found" from `discovery.status`
- [ ] Queue event bodies contain only `runId` (test asserts the pushed body's keys)
- [ ] No raw events are written: the `run_result` JSON schema has no per-event array (test)
- [ ] **Live (DEV_SITE)**: on the dev-site project M1-03 used, `forge deploy -e development` then
      "Find the procedure" reaches `drafted`. If that project has fewer than 30 resolved items, it
      reaches `not-enough-signal` instead; the ≥ 30 live path is then proven by M2-GATE on the
      sample. `forge logs` shows the run's steps with one `runId` and their timings
- [ ] `npm run typecheck`, `npm run lint`, `node scripts/validate-manifest.mjs` and
      `./scripts/landing-checks.sh --fast` pass

## Deliverables

- `src/handlers/resolvers/discovery.ts`
- `src/handlers/consumers/discovery-{collect,label}.ts`
- `src/adapters/kvs/lease.ts`
- `src/adapters/jira/client.ts` (429 and 5xx handling)
- `src/adapters/sql/runs.ts`
- `manifest.yml` (queue, consumers)
- Tests next to each file

## Validation Gate

```bash
set -euo pipefail
npx vitest run src/handlers/consumers src/handlers/resolvers/discovery src/adapters/kvs src/adapters/jira src/adapters/sql
npm run typecheck
npm run lint
node scripts/validate-manifest.mjs
./scripts/landing-checks.sh --fast
python3 scripts/check-prereqs.py
forge deploy -e development --non-interactive
# after clicking "Find the procedure" on the dev site:
forge logs -e development --since 15m | grep -E '"runId"' | grep -E 'collect|label|drafted|not-enough-signal'
```

## Handoff → M2-04, M2-06, M2-07, M2-GATE, M3-11

Comment with:
- the resolver names and payloads (`discovery.start`, `discovery.status`)
- the `run_result` JSON shape
- the error codes
- the label-consumer seam where M2-06 plugs in
- the measured Jira calls and duration of the live run

M2-07 polls `discovery.status`. M3-11 uses the call counts.
