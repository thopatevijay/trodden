---
title: "M1-04 · Observability baseline: JSON logs with runId, run timings, tokens and failures, admin health panel"
milestone: "M1 · Walking Skeleton"
labels: ["backend", "frontend"]
blocked_by: ["M1-03", "M1-05"]
estimate: "3h"
resources: []
needs: ["P-01"]
---

## Context

There is no external APM: nothing leaves Atlassian ([ADR-0015](../../docs/adr/0015-observability.md)).
Yet Trodden has latency SLOs (discovery ≤ 5 min, agent read p95 ≤ 2 s) and a paid dependency (Forge
LLM, billed to the developer on every site; [ADR-0017](../../docs/adr/0017-cost-model.md)). So the
app must observe itself: structured JSON logs that carry `runId`, the `run` table as the record of
step timings, token use and failures, and an admin health panel that shows them. Adding this now,
on the walking skeleton, means every M2 and M3 consumer is observable from its first commit.
Rubric: Technological Implementation (a judge can see the system's health) and Design.

## Scope

1. **Logger** (`src/adapters/log/index.ts`): `log(level, event, fields)` writes one JSON line
   `{ ts, level, event, runId?, procedureId?, step?, ms?, code? }`. A field allow-list: it never
   writes issue text, status names, comment text, SOP text, emails, tokens or request bodies
   ([ADR-0012](../../docs/adr/0012-untrusted-text.md), [ADR-0026](../../docs/adr/0026-privacy-and-retention.md)).
   `withRunLog(runId)` returns a child logger bound to the run.
2. **Run timings** (`src/adapters/sql/runs.ts`, extended): the M1-03 consumer records
   `collect_ms`, `mine_ms`, `cases_n`, `error_code`, `error_detail` (capped at 500 chars, no user
   text) with single-statement updates keyed by `run_id`. `llm_calls`, `tokens_in`, `tokens_out`
   are written by M2-06 through the same function (`recordRunStep(runId, step, metrics)`).
3. **Consumer and resolvers** instrumented: start, step done (with `ms`), failure (with `code`), for
   the M1-03 consumer and resolvers.
4. **Health panel**: a `jira:adminPage` Custom UI page (`static/ui/src/pages/AdminHealth.tsx`) and
   resolver `src/handlers/resolvers/adminHealth.ts`:
   - recent 20 runs: work type (names resolved when read), state, step timings, cases, tokens
   - failures in the last 24 h, grouped by `error_code`
   - today's LLM spend: reads the KVS daily token counter key `llm:tokens:<YYYY-MM-DD>` (UTC);
     shows "No LLM calls today" when absent (M2-06 writes it)
   - pending Teamwork Graph publications: count of `version` rows with `twg_status = 'pending'`
   - a link to the Forge developer console metrics for invocation errors
   - the resolver requires a **site admin** server-side, via M1-05's
     `src/adapters/permissions` `isSiteAdmin()`; a non-admin gets `not_found`
5. Built to the admin spec in `docs/design/` (M0-09): empty (no runs yet), loading and error
   states; times in the viewer's time zone ([ADR-0018](../../docs/adr/0018-global-readiness.md));
   strings in `static/ui/src/i18n/en.json`.

**Order note:** this ticket uses M1-05's admin check. M1-05 is shorter and starts earlier, so it
normally merges first. If `src/adapters/permissions` has no `isSiteAdmin` when this ticket starts,
log it with `/backlog` and post a `blocker` comment on M1-05; do not write a second permission adapter.

## Out of scope

- Writing token counts and the spend cap (M2-06); the kill switch and settings (M2-06, M3-07)
- Retry for publications (M3-06)
- External APM, alerts by email (rejected in ADR-0015)

## Acceptance Criteria

- [ ] `npx vitest run src/adapters/log src/adapters/sql src/handlers` passes, including: the logger
      drops any field not on the allow-list (test passes `{ summary: 'secret text', email: 'a@b.c' }`
      and asserts neither appears in the output); every consumer log line carries `runId`
- [ ] Replaying the M1-03 consumer test writes `collect_ms`, `mine_ms` and `cases_n` to the run
      row; a forced Jira failure writes `error_code` and a capped `error_detail`
- [ ] The health resolver returns `not_found` for a non-admin context (test with a stubbed
      permission adapter) and the four sections for an admin
- [ ] `npm run build --workspace static/ui` succeeds; all panel strings are in `en.json`
- [ ] The `ui-reviewer` agent passes the health panel against `docs/design/` (empty, loading, error)
- [ ] `node scripts/validate-manifest.mjs` and `./scripts/landing-checks.sh --fast` pass

## Deliverables

- `src/adapters/log/index.ts` + test
- `src/adapters/sql/runs.ts` (`recordRunStep`, `recentRuns`, `failuresSince`, `pendingPublications`)
- `src/handlers/resolvers/adminHealth.ts`, instrumented `src/handlers/consumers/collect.ts`
- `static/ui/src/pages/AdminHealth.tsx`, `static/ui/src/i18n/en.json`
- `manifest.yml` (`jira:adminPage`)

## Validation Gate

```bash
set -euo pipefail
npx vitest run src/adapters/log src/adapters/sql src/handlers
npm run typecheck
npm run lint
npm run build --workspace static/ui
node scripts/validate-manifest.mjs
grep -n "jira:adminPage" manifest.yml
# no raw console logging outside the logger
! grep -rn "console\.\(log\|info\|warn\|error\)" src/handlers src/adapters --include=*.ts | grep -v "src/adapters/log/"
./scripts/landing-checks.sh --fast
```

## Handoff → M2-03, M2-06, M3-06, M1-GATE

Comment: the logger API and allow-list, `recordRunStep`'s metrics shape, and the KVS key
`llm:tokens:<YYYY-MM-DD>` the panel reads (M2-06 must write exactly that key in its KVS
transaction). M3-06 adds Retry beside the pending-publications count.
