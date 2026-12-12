---
title: "M1-05 · Security baseline: context-sourced IDs, permission adapter (bulk BROWSE, admin), append-only audit"
milestone: "M1 · Walking Skeleton"
labels: ["security", "backend"]
blocked_by: ["M1-01"]
estimate: "4h"
resources: []
needs: ["P-01"]
---

## Context

Custom UI payloads are client-controlled, and work-type names repeat across projects. Every
surface Trodden adds later (project page, issue panel, Rovo action, MCP tools, Teamwork Graph)
must enforce Jira's permissions server-side the same way
([ADR-0011](../../docs/adr/0011-authorization.md)). The STRIDE table in `docs/architecture.md` §8
names the three controls this ticket provides once, so no later ticket re-implements them:

- **Spoofing**: project and issue IDs come only from `req.context.extension`
- **Information disclosure**: every read checks BROWSE_PROJECTS as the calling user, one bulk call
  for lists; no access returns the same "not found" as a missing object and never names the owner
- **Repudiation**: an append-only audit with UNIQUE `idem_key`
  ([ADR-0004](../../docs/adr/0004-append-only-consistency.md), [ADR-0006](../../docs/adr/0006-idempotency-keys.md))

Rubric: Technological Implementation (security is part of "production-ready"), and the Agents and
MCP bonuses, which depend on agents never reading a procedure the user cannot see.

## Scope

1. **Context IDs** (`src/handlers/context.ts`): `contextIds(req)` returns
   `{ accountId, projectId?, issueId?, issueTypeId? }` typed with M1-02's branded IDs, read only
   from `req.context` (`accountId`, `extension.project.id`, `extension.issue.id`,
   `extension.issueType.id`). There is no function that reads an ID from a payload.
2. **Permission adapter** (`src/adapters/permissions/index.ts`), all calls **as the user**, each
   with a timeout:
   - `canBrowse(projectIds[]): Set<ProjectId>`: one `POST /rest/api/3/permissions/check` with
     `projectPermissions: [{ permissions: ['BROWSE_PROJECTS'], projects }]`, chunked only if the API
     limit requires it
   - `isProjectAdmin(projectId)`: `ADMINISTER_PROJECTS` through the same call
   - `isSiteAdmin()`: global `ADMINISTER` through the same call
   - on any error the answer is "no" (fail closed), logged with a code, never the response body
3. **Guard** (`src/handlers/guard.ts`): `requireBrowse(ctx)`, `requireProjectAdmin(ctx)`,
   `requireSiteAdmin(ctx)` and the single `NOT_FOUND` response shape. A resolver for a missing
   object and a resolver for a forbidden one return byte-identical responses.
4. **Audit writer** (`src/adapters/sql/audit.ts`): `appendAudit({ kind, idemKey, actorAccountId, procedureId?, versionN?, data })`
   as one `INSERT IGNORE` on the UNIQUE `idem_key` (a duplicate is a no-op, reported as
   `duplicate`). `data` is JSON with IDs and counts only, no free text. The module exports no
   update or delete (90-day expiry of `agent_read` rows is M3-07's purge, a separate function).
   Idempotency-key builders are pure, in `src/domain/audit.ts` (e.g.
   `agentReadKey(versionId, accountId, minuteBucket)`).
5. **Wiring**: rebase on `main` before landing and wrap **every resolver present in
   `src/handlers/resolvers/` at that moment** (M1-03's project page, M1-04's health panel if merged)
   with the guard; replace any interim permission calls M1-03 made behind the same interface. If
   M1-03 has not merged yet, post a `blocker` comment on M1-03 telling it to use this adapter.
6. Tests replay the `permissions/check` fixtures (granted and denied) that M0-03 recorded under
   `fixtures/jira/` (its title covers permissions). This ticket claims no `DEV_SITE`, so if those
   fixtures are missing, log it with `/backlog` and post a `blocker` comment on M0-03; do not
   hand-write a response.

## Out of scope

- Owner assignment and approval rights (M2-08 uses `isProjectAdmin` and the owner check)
- Teamwork Graph principals ([ADR-0025](../../docs/adr/0025-teamwork-graph-principals.md), M3-06)
- Retention, account-ID purge and uninstall cleanup (M3-07)
- Action and MCP input resolution as the user (M2-09, M2-11; they reuse this adapter)

## Acceptance Criteria

- [ ] `npx vitest run src/adapters/permissions src/adapters/sql src/handlers src/domain/audit` passes, including:
  - [ ] `canBrowse` for 3 projects makes exactly **one** HTTP call (counted in the test) and maps
        the recorded granted/denied fixture correctly
  - [ ] a permission-call error or timeout yields "no access"
  - [ ] the forbidden and the missing responses are deep-equal, and neither contains an account ID
  - [ ] `contextIds` ignores a payload carrying `projectId`/`issueId` (test passes both and asserts
        the context values win)
  - [ ] `appendAudit` with the same `idemKey` twice inserts one row (SQL fake asserting `INSERT IGNORE`)
- [ ] Every exported resolver in `src/handlers/resolvers/` is wrapped by a guard (a test imports
      the resolver map and asserts each handler is guarded)
- [ ] No `UPDATE` or `DELETE` on `audit` in `src/` (grep check)
- [ ] `npm run typecheck`, `npm run lint` and `./scripts/landing-checks.sh --fast` pass

## Deliverables

- `src/handlers/context.ts`, `src/handlers/guard.ts`
- `src/adapters/permissions/index.ts`, `src/adapters/sql/audit.ts`, `src/domain/audit.ts`
- Tests beside each (replaying M0-03's `fixtures/jira/` permission fixtures)
- Guard wiring in `src/handlers/resolvers/*.ts`

## Validation Gate

```bash
set -euo pipefail
npx vitest run src/adapters/permissions src/adapters/sql src/handlers src/domain/audit
npm run typecheck
npm run lint
# IDs only from the context (ADR-0011)
! grep -rnE "payload\.(projectId|issueId|accountId)" src/handlers
# audit is append-only (ADR-0004)
! grep -rniE "(update|delete from)\s+\`?audit\`?" src
ls fixtures/jira/ | grep -i permission
./scripts/landing-checks.sh --fast
```

## Handoff → M1-03, M1-04, M2-04, M2-08, M2-09, M2-11, M2-12, M3-07

Comment: the adapter and guard signatures, the `NOT_FOUND` shape, the audit `kind` values and
key builders, and which resolvers were wired at merge time. Every later resolver, the action and
the MCP tools must use `contextIds` + a guard; M2-09 writes `agent_read` audits with `agentReadKey`.
