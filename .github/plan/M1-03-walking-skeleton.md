---
title: "M1-03 · Walking skeleton: project page lists work types → queued collect → naive graph → draft rendered; deployed to production"
milestone: "M1 · Walking Skeleton"
labels: ["backend", "frontend", "critical"]
blocked_by: ["M1-01", "M1-02", "M0-03", "M0-09"]
estimate: "6h"
resources: ["DEPLOY", "DEV_SITE"]
needs: ["P-01", "P-02", "P-05", "P-07", "P-08", "P-11", "P-12", "P-19", "P-21", "P-23", "P-25"]
---

## Context

The first build milestone makes one path work end to end, through **every layer**, in the
**production** environment judges will install from. Later milestones deepen each layer; none of
them should be the first to discover that a module, scope, queue, SQL migration or CSP rule does not
work on a real site. This is the thin slice of storyboard scene 1:00 ("Find the procedure"):

```
Custom UI project page ─bridge─► resolver (25 s) ─queue {runId}─► consumer (≤ 900 s)
   ─► src/adapters/jira (search/jql + changelog/bulkfetch) ─► src/domain (naive directly-follows graph)
   ─► src/adapters/sql (run, run_active, run_result) ◄─ resolver ◄─ UI polls every 2 s ─► draft rendered
```

ADRs this slice must already respect: queue consumers carry only IDs
([ADR-0005](../../docs/adr/0005-async-pipeline.md)); project ID from `req.context`, BROWSE checked,
"not found" on no access ([ADR-0011](../../docs/adr/0011-authorization.md)); activities keyed by
status ID, names resolved when read ([ADR-0024](../../docs/adr/0024-stable-ids.md)); status names
are untrusted text ([ADR-0012](../../docs/adr/0012-untrusted-text.md)); one active run per procedure
via the `run_active` UNIQUE key ([ADR-0004](../../docs/adr/0004-append-only-consistency.md));
migrations lazily on first use ([ADR-0023](../../docs/adr/0023-migrations-on-lifecycle.md));
Jira-only install, no `licensing` ([ADR-0002](../../docs/adr/0002-jira-only-install.md)).
Rubric: Technological Implementation (works via the installation link) and Design (built to
`docs/design/` from day one).

**Data on the dev site.** The sample workspace arrives in M2-04, so the live run uses the project
with resolved history that the M0-02/M0-03 spikes left on the dev site (its key is in
`.dev-refs.md`). Tests use the M0-03 recorded fixtures under `fixtures/jira/`.

## Scope

1. **Manifest** (`manifest.yml`, hot file): `jira:projectPage` (Custom UI `resource` → `static/ui`
   build) with its `resolver` function; a `queue` + `consumer` module for `discovery-collect`;
   scopes only what the slice uses (`read:jira-work`, plus what `@forge/sql` and the permission
   calls need, as recorded by M0-03); no Confluence scopes; no `licensing`.
2. **Resolvers** (`src/handlers/resolvers/projectPage.ts`), each under 25 s, IDs only from
   `req.context.extension.project.id`:
   - `listWorkTypes()`: `ensureMigrated()` first (return `{ state: 'setting_up' }` while pending);
     BROWSE check; the project's issue types (IDs + names resolved now) via the Jira adapter
     **as the user**
   - `startDiscovery({ issueTypeId })`: `issueTypeId` is a selection, validated against the
     project's issue types from the server-side call; creates the `work_procedure` row if absent
     (`INSERT … SELECT … WHERE NOT EXISTS`, UNIQUE on project + type) only for a project admin;
     inserts `run` (`queued`) and claims `run_active` (UNIQUE on `procedure_id`; a duplicate
     returns the existing active run instead of starting a second); pushes `{ runId }` only
   - `getRun({ runId })`: state, counts and, when `drafted`, the draft with deterministic labels
     (status names resolved now); a run of a project the caller cannot BROWSE, or of another
     project than the context's, returns `not_found`
   - Permission checks use M1-05's `src/adapters/permissions` if it is on `main` when this ticket
     starts. If not, implement the two calls behind exactly the interface M1-05 defines
     (`canBrowse`, `isProjectAdmin`) so M1-05 extends rather than replaces them
3. **Consumer** (`src/handlers/consumers/collect.ts`): reads `runId`, loads the run, moves it
   `queued → collecting → mining → drafted` with `nextRunState` (M1-02), and is idempotent:
   a redelivered event for a run already `drafted` is a no-op (`run_result` PK is `run_id`).
   Collects as the app (no user in a queue):
   - `src/adapters/jira/search.ts`: `POST /rest/api/3/search/jql`, JQL
     `project = <id> AND issuetype = <id> AND resolution IS NOT EMPTY ORDER BY resolutiondate DESC`,
     minimal `fields` (`resolutiondate`, `status`, `issuetype`), up to 100 items in the skeleton
     (M2-03 raises it to 500 with checkpoints), paginated by `nextPageToken`
   - `src/adapters/jira/changelog.ts`: `POST /rest/api/3/changelog/bulkfetch` with
     `fieldIds: ["status"]`, paginated; maps each status change to M1-02's change record
     (`{ at, fieldId, toId, changeId }`), IDs only
   - every call has a timeout; a 429 or 5xx fails the run with `error_code = 'rate_limited' | 'jira_error'`
     (delayed requeue honouring `Retry-After` is M2-03)
   - raw events stay in memory in this one step; only aggregates are written
     ([ADR-0003](../../docs/adr/0003-forge-sql-system-of-record.md))
   - writes `run_result`, sets `drafted` (or `failed` with the error code), deletes its `run_active` row
4. **Naive graph** (`src/domain/mining/naiveDfg.ts`): from M1-02 `Case[]`, a directly-follows
   graph (edge → cases supporting it), and a naive draft: one `Step` per activity seen in ≥ 1 case,
   ordered by median first position, `support { n, N }` and `evidenceKeys` from the cases, passing
   `validateDraft`. Deterministic for the same input. No filtering, spine, rework or rules (M2-01).
5. **UI** (`static/ui/src/pages/ProjectPage.tsx` and components), built to the home and draft
   specs in `docs/design/` (M0-09): a list of work types with "Find the procedure"; a progress
   state polling `getRun` every 2 s; the draft as an ordered step list with "n of N cases" and the
   edge list with counts (the full review screen is M2-07). States: "Setting up…", loading, empty
   (no work types; zero resolved items), error (failed run with a plain reason, not found). All
   strings in `static/ui/src/i18n/en.json`. Status names render as text, capped, never as HTML.
6. **Deploy**: development first (`forge deploy -e development`, upgrade the dev-site install),
   then **production through the M0-08 deploy workflow** (owner-approved per
   [ADR-0016](../../docs/adr/0016-ci-and-deploy.md)), and install the production environment on
   the dev site. Never a local `forge deploy -e production`.
7. **Evidence**: `docs/evidence/M1-03-walking-skeleton.md`: the production app version, the run
   ID, cases collected, run duration, and a screenshot of the rendered draft
   (`docs/screenshots/m1-03-draft.png`; review shots go in `.review/M1-03/`).

## Out of scope

- Mining quality: frequency filter, spine, rework, variants, outliers, "not enough signal" (M2-01)
- Chained, checkpointed consumers, lease, 429 requeue, 500 cases (M2-03)
- LLM labels (M2-06); the full draft review screen (M2-07); approval (M2-08)
- JSON logger and health panel (M1-04); the full permission adapter and audit (M1-05)

## Acceptance Criteria

- [ ] `npx vitest run src/domain/mining src/adapters/jira src/handlers` passes: the Jira adapters
      replay the M0-03 fixtures from `fixtures/jira/` and produce change records with status
      **IDs**; the consumer test replays fixtures end to end into an in-memory SQL fake and yields a
      draft that passes `validateDraft`; a redelivered `{ runId }` writes nothing new
- [ ] A test proves `startDiscovery` ignores any `projectId` in the payload and uses the context's,
      rejects an `issueTypeId` not in the project, and a second call while a run is active returns
      the same `runId`
- [ ] The queue payload type is `{ runId: string }` and nothing else (type test + grep)
- [ ] `npm run build --workspace static/ui` succeeds; `en.json` contains every UI string (no
      hard-coded user-facing literals in `static/ui/src/pages`)
- [ ] `node scripts/validate-manifest.mjs` passes; the manifest has no `confluence` and no `licensing`
- [ ] Live on the dev site (development env): choosing a work type on the spike project shows
      progress, then a draft whose steps show "n of N cases"; the `run` row ends `drafted`
- [ ] **Production**: the deploy workflow run is green; the production environment is installed on
      the dev site and the same flow renders a draft there; version and run ID recorded in
      `docs/evidence/M1-03-walking-skeleton.md` with the screenshot
- [ ] The `ui-reviewer` agent passes the project page against `docs/design/` (empty, loading,
      error states included)
- [ ] `./scripts/landing-checks.sh --fast` passes

## Deliverables

- `manifest.yml`
- `src/handlers/resolvers/projectPage.ts`, `src/handlers/consumers/collect.ts`, `src/handlers/index.ts`
- `src/adapters/jira/search.ts`, `src/adapters/jira/changelog.ts`, `src/adapters/jira/issueTypes.ts`, `src/adapters/jira/http.ts` (timeouts, one error type)
- `src/adapters/sql/runs.ts` (run, run_active, run_result, work_procedure writes and reads)
- `src/domain/mining/naiveDfg.ts` + test
- `static/ui/src/pages/ProjectPage.tsx`, `static/ui/src/components/DraftList.tsx`, `static/ui/src/i18n/en.json`
- Tests beside each file; `docs/evidence/M1-03-walking-skeleton.md`, `docs/screenshots/m1-03-draft.png`

## Validation Gate

```bash
set -euo pipefail
python3 scripts/check-prereqs.py --ticket M1-03
npx vitest run src/domain/mining src/adapters/jira src/handlers
npm run typecheck
npm run lint
npm run build --workspace static/ui
node scripts/validate-manifest.mjs
! grep -nE "confluence|^\s*licensing:" manifest.yml
# queue payloads carry only IDs (ADR-0005)
grep -rn "push(" src/handlers | grep -v "runId" && { echo "queue payload is not {runId}"; exit 1; } || true
# IDs from context, never the payload (ADR-0011)
! grep -rnE "payload\.(projectId|issueId)" src/handlers
./scripts/landing-checks.sh --fast
# live: development (claims DEV_SITE)
forge deploy -e development --non-interactive
forge install --upgrade -e development --site "$FORGE_DEV_SITE" --product jira --non-interactive
forge logs -e development --since 15m > "$TMPDIR/m1-03-dev.log"; grep -c "collect" "$TMPDIR/m1-03-dev.log"
# live: production through the M0-08 workflow (claims DEPLOY), then install on the dev site
gh workflow run deploy.yml -f environment=production
gh run watch "$(gh run list --workflow deploy.yml -L 1 --json databaseId -q '.[0].databaseId')" --exit-status
forge install -e production --site "$FORGE_DEV_SITE" --product jira --non-interactive || \
  forge install --upgrade -e production --site "$FORGE_DEV_SITE" --product jira --non-interactive
test -s docs/evidence/M1-03-walking-skeleton.md && test -s docs/screenshots/m1-03-draft.png
```

(Use the workflow file name M0-08 created if it is not `deploy.yml`.)

## Handoff → M1-04, M1-05, M2-01, M2-03, M2-07, M1-GATE

Comment: the production app version and installation state; the resolver and consumer names; the
queue name; the `run_result` JSON shape; the fixture files used; measured run duration and case
count; and whether the permission checks came from M1-05 or the interim implementation (if
interim, post a `blocker` comment on M1-05 naming the resolvers it must wire). M1-04 adds logging
and timings to this consumer; M2-03 replaces it with the chained pipeline; M2-01 replaces the naive
graph; M2-07 replaces the draft list.
