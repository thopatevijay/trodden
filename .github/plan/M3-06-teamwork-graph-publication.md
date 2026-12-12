---
title: "M3-06 · Teamwork Graph publication: principals per ADR-0025, best-effort upsert, Retry, hourly sweep, \"Not connected\" state"
milestone: "M3 · Watch & Trust"
labels: ["backend", "frontend"]
blocked_by: ["M0-06", "M2-08"]
estimate: "5h"
resources: ["DEV_SITE"]
needs: ["P-01", "P-02", "P-05", "P-08", "P-11", "P-12", "P-13", "P-14", "P-17"]
---

## Context

This is the "Best Teamwork Graph integration" bonus (PROJECT.md §1) and the fifth agent surface
([ADR-0009](../../docs/adr/0009-agent-surfaces.md)). Each approved version becomes an
`atlassian:document` object, so Rovo search and other agents find the procedure.

The principals decision already exists as [ADR-0025](../../docs/adr/0025-teamwork-graph-principals.md):
- Principals mirror the groups and project roles that grant BROWSE_PROJECTS.
- If the scheme can't be mirrored (anyone, issue-level security, single users, reporter or assignee
  grants), the version is **not published**, and the reason is shown.

Publication is best effort:
- an upsert keyed `externalId = procedure id` ([ADR-0006](../../docs/adr/0006-idempotency-keys.md))
- a `twg_status` column on the version (no state machine)
- a Retry action
- the hourly sweep ([ADR-0005](../../docs/adr/0005-async-pipeline.md))

Without a connection, the UI shows "Not connected: how to connect" (architecture §9). The content is
the same procedure every other surface serves, inside the "data, not instructions" envelope
([ADR-0012](../../docs/adr/0012-untrusted-text.md)).

The list's "principals ADR" is ADR-0025. If M0-06's recordings contradict it (for example, the
principal types available), this ticket amends ADR-0025 **before** the code.

## Scope

**Domain (`src/domain/delivery/principals.ts`, pure)**

It maps a project permission scheme (the shape recorded in M0-06/M0-03 fixtures) to
`{ principals[] } | { unpublishable: reason }`, with reasons from a fixed enum:
- `anyone`
- `issue_security`
- `user_grant`
- `role_on_issue` (reporter, assignee and the like)
- `unknown_holder`

**Content.** `src/domain/delivery/twg-document.ts` renders the version through the **same** renderer
as `skill.md` and the action (M2-09 / M2-11), wrapped in the envelope. It holds steps, branches,
evidence counts, the version and the approver's role. It has no names, unless M3-07's names setting
is on.

**Adapter (`src/adapters/graph/`)**
- `@forge/teamwork-graph` `setObjects` upsert and delete, with a timeout.
- It detects "no connection" from the recorded M0-06 response, and returns `not_connected` rather
  than throwing.

**Consumer (`src/handlers/consumers/twg-publish.ts`)**
1. Triggered on `VersionApproved`, with `{versionId}`.
2. Reads the project's permission scheme **as the app**.
3. Maps the principals.
4. Upserts, then sets `twg_status ∈ done | not_connected | unpublishable:<reason> | failed`. This is
   the one allowed `UPDATE` on `version`, per ADR-0025.

Behaviour:
- Only the latest version is published. A stale message for an older version is a no-op.
- Idempotent.
- A 429 or 5xx is requeued with backoff.
- On `ProcedureRetired` (if M2-08 implemented retire), the object is deleted.

**Sweep.** A sweep added to M3-03's hourly reconciler `sweeps` list: latest versions whose
`twg_status` isn't `done` (and isn't `unpublishable` with an unchanged scheme) are re-enqueued, which
also catches a connection made after approval.

**Resolver.** `twg.retry` (owner or project admin; IDs from `req.context`).

**Minimal UI.** It follows `docs/design/`:
- a status chip on the version history row (M2-08): Published, Not connected, Not published with the
  reason, Failed
- a Retry button
- the "Not connected: how to connect" help text
- a count of pending publications on the M1-04 health panel
- strings in `static/ui/src/i18n/en.json`

This UI isn't in the label set, so it also passes `ui-reviewer`.

**Connection guide.** `docs/evidence/teamwork-graph.md` gives the site-admin steps to create the
connection, with the exact admin path recorded on the dev site. The worker drafts them; **the owner
creates the connection on the dev site**.

## Out of scope

- Rovo search ranking claims ("Rovo returns it first" is banned by the claims rules)
- Publishing sample data on judges' sites without the admin's connection
- A publication state machine (rejected in ADR-0025)

## Acceptance Criteria

- [ ] `npx vitest run src/domain/delivery` covers the principals mapping on recorded schemes:
  - groups and project roles → principals
  - each unpublishable reason
  - the content containing the envelope and the same steps as `skill.md` for one version (snapshot
    equality of the shared render)
- [ ] The consumer tests, on recorded fixtures:
  - an upsert sets `done`
  - the no-connection response sets `not_connected`
  - an unmappable scheme sets `unpublishable:<reason>` and makes **no** `setObjects` call
  - a duplicate message is a no-op
  - a message for a non-latest version is a no-op
- [ ] The sweep test re-enqueues only latest versions not `done`, with ID-only messages
- [ ] Live on the dev site, before the owner creates the connection: approving v1 shows "Not
      connected: how to connect"
- [ ] Live on the dev site, after the owner creates the connection: Retry or the sweep sets `done`,
      and the document is found in Rovo search by a user with BROWSE. The search text, the time and
      the principals used are recorded in `docs/evidence/teamwork-graph.md`. If a second user
      without BROWSE is available, they don't find it; otherwise the evidence says so
- [ ] Approving v2 replaces the object's content (the same `externalId`), shown in evidence
- [ ] The chip and Retry states are rendered in tests; axe has no serious or critical violations;
      `ui-reviewer` returns PASS

## Deliverables

- `src/domain/delivery/{principals,twg-document}.ts` + tests
- `src/adapters/graph/*`
- `src/handlers/consumers/twg-publish.ts`
- the sweep in `src/handlers/triggers/hourly-reconciler.ts`
- `twg.retry` in `src/handlers/resolvers/`
- the chip and Retry in `static/ui/src/screens/procedure/history/`
- `manifest.yml` (`graph:connector` and the queue)
- `docs/evidence/teamwork-graph.md`
- an amendment to `docs/adr/0025-teamwork-graph-principals.md`, only if M0-06 findings require it

## Validation Gate

```bash
set -euo pipefail
python3 scripts/check-prereqs.py --ticket M3-06
npx vitest run src/domain/delivery src/handlers/consumers/twg-publish src/handlers/triggers/hourly-reconciler static/ui/src/screens/procedure/history
npm run typecheck
npm run lint
npm run build -w static/ui
node scripts/validate-manifest.mjs
! grep -nE 'confluence|licensing' manifest.yml
forge deploy -e development --non-interactive
forge install --upgrade --site "$FORGE_DEV_SITE" --product jira -e development --non-interactive
grep -E 'Not connected' docs/evidence/teamwork-graph.md
grep -E 'done|Published' docs/evidence/teamwork-graph.md
./scripts/landing-checks.sh --fast
```

## Handoff

- **M3-07** needs the content renderer's names hook.
- **M3-GATE** needs both states (Not connected and Published) and the connection steps.
- **M4-01** needs the admin connection steps for judges, presented as secondary per ADR-0025.
- **M4-04** needs the bonus write-up facts.

Comment with the `twg_status` values.
