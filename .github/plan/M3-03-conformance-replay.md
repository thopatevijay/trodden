---
title: "M3-03 · Conformance: replay new resolved work against the approved graph, issue-event trigger, hourly reconciler, unknown-status detector"
milestone: "M3 · Watch & Trust"
labels: ["backend", "critical"]
blocked_by: ["M2-08"]
estimate: "6h"
resources: []
needs: ["P-01"]
---

## Context

The "Watch" pillar (Innovation, Potential Impact) begins here. Every case resolved **after** v_N was
approved is replayed against v_N's graph, and the result is a verdict with deviations. M3-04 turns
repeated deviations into drift alerts, and M3-05 feeds this path in the demo
(storyboard 3:10, "six refunds skip the legal check").

Rules from the ADRs:
- Replay against the approved directly-follows graph ([ADR-0007](../../docs/adr/0007-discovery-algorithm.md)).
- The issue-event trigger and the hourly reconciler feed one queue whose messages carry only IDs
  ([ADR-0005](../../docs/adr/0005-async-pipeline.md)).
- Checks are idempotent on UNIQUE (`issue_id`, `resolved_at`, `version_n`)
  ([ADR-0006](../../docs/adr/0006-idempotency-keys.md), [ADR-0004](../../docs/adr/0004-append-only-consistency.md)).
- An unknown status ID means "workflow changed since vN", **never drift**
  ([ADR-0024](../../docs/adr/0024-stable-ids.md)).
- Only cases resolved after approval count.
- SLO: a verdict ≤ 2 min after an item resolves (architecture §9).

## Scope

**Domain (`src/domain/conformance/`, pure)**

`replay.ts` takes a case's event sequence (activity IDs from the history module's event-log builder,
reused from M2) and a version's steps, edges and branches. It returns:
`{ verdict: "conforming" | "deviating" | "workflow_changed", deviations[] }`.

- Each deviation has a stable `deviation_key`, made of the kind and step key (and the branch ID if
  any). Kinds:
  - `skipped:<stepKey>`
  - `extra:<activityId>`
  - `order:<stepKey>`
  - `wrong_branch:<branchId>`
- Rework loops collapse exactly as in mining (ADR-0007).
- Branch conditions are evaluated on the case's attributes, from the same field IDs as the decision
  rules.
- An activity ID unknown to the version's activity set (stored with the version at approval:
  observed activities, including the ones the filter removed) gives `workflow_changed` with the
  unknown IDs. It does not give deviations.

`rate.ts` gives the conformance rate for a version: conforming ÷ checked (excluding
`workflow_changed`). It is shown in the product (PROJECT.md §2 success metrics).

**Trigger (`src/handlers/triggers/issue-resolved.ts`)**
- An `avi:jira:updated:issue` trigger.
- It filters to events whose changelog sets a resolution, and pushes only `{issueId}` to the
  `conformance` queue.
- No Jira calls in the trigger.

**Consumer (`src/handlers/consumers/conformance-check.ts`)**
1. Load the issue's project and issue-type IDs and its `resolved_at`.
2. Find the procedure and the current version (`max(n)`).
3. Skip if there is none, or if it was resolved before `approved_at`.
4. Fetch the changelog with `changelog/bulkfetch` and minimal `fieldIds` (ADR-0020).
5. Replay.
6. Write the `check` row with a guarded `INSERT … SELECT … WHERE NOT EXISTS`.

Then it calls a `afterCheck(procedureId, versionN)` hook, which M3-04 fills with drift evaluation.
Other behaviour:
- A Jira 429 is requeued with a delay honouring `Retry-After`, and a 5xx with backoff and jitter.
- Every outbound call has a timeout.
- The consumer is idempotent.
- It logs JSON with the `procedureId` and `issueId`, never issue text.

**Reconciler (`src/handlers/triggers/hourly-reconciler.ts`)**
- A `scheduledTrigger` running hourly.
- For each procedure with an approved version, a JQL by IDs:
  `project = <id> AND issuetype = <id> AND resolved >= "<approved_at>"`, paged with minimal fields.
- It enqueues the issue IDs that have no `check` for the current version, in batches.
- It exposes a `sweeps` list that M3-06 extends with the Teamwork Graph sweep (one reconciler, not two).

**Unknown status.** A `workflow_changed` check is surfaced by a query,
`openWorkflowChange(procedureId, versionN)`, returning the unknown IDs and the first-seen time, for
M3-04's banner.

**Manifest.** The trigger, the scheduled trigger, the `conformance` queue and the consumer go in
`manifest.yml`, with no new scopes beyond `read:jira-work` (check against the M0-03 scopes).

## Out of scope

- Drift alert logic and UI (M3-04)
- Simulating cases (M3-05)
- The Teamwork Graph sweep body (M3-06)
- Re-checking cases resolved before approval, which never count

## Acceptance Criteria

- [ ] `npx vitest run src/domain/conformance` passes, with cases for:
  - conforming
  - a skipped step
  - an extra activity
  - order
  - a wrong branch
  - rework collapse
  - unknown status → `workflow_changed` with no deviations
  - the rate excluding `workflow_changed`
- [ ] Replay over M2-04's ground-truth cases gives 100% conforming against a version approved from
      that ground truth. Removing the legal-check step from a case gives exactly
      `skipped:<legalCheckKey>`
- [ ] The trigger filter test, on a recorded `avi:jira:updated:issue` payload in `fixtures/jira/`:
  - a resolution change enqueues `{issueId}` and nothing else
  - a summary edit enqueues nothing

  If no payload was recorded in M0, log it to BL-01 and test against the documented payload shape;
  the live proof is in M3-05 and M3-GATE.
- [ ] The consumer, replaying the recorded `fixtures/jira/changelog-bulkfetch*.json`:
  - writes one `check`
  - a duplicate delivery writes none
  - a case resolved before `approved_at` writes none
  - a recorded 429 response requeues with the `Retry-After` delay
- [ ] The reconciler test enqueues only issue IDs without a check, and its message bodies contain
      only IDs (assert the message schema)
- [ ] No `UPDATE` on `check` rows in `src/adapters/sql` (`grep`)

## Deliverables

- `src/domain/conformance/{replay,rate}.ts` + tests
- `src/handlers/triggers/issue-resolved.ts`, `src/handlers/triggers/hourly-reconciler.ts`
- `src/handlers/consumers/conformance-check.ts`
- `src/adapters/sql/checks.ts`
- the version activity set stored at approval: a migration column, if M2-08 didn't store it
- `manifest.yml` entries

## Validation Gate

```bash
set -euo pipefail
npx vitest run src/domain/conformance src/handlers/triggers src/handlers/consumers/conformance-check
npm run typecheck
npm run lint
node scripts/validate-manifest.mjs
# check rows are append-only
! grep -rniE 'update\s+`?check`?\s' src/adapters/sql
# queue payloads carry IDs only
grep -n 'issueId' src/handlers/triggers/issue-resolved.ts
./scripts/landing-checks.sh --fast
```

## Handoff

- **M3-04** needs:
  - the `afterCheck` hook
  - the `check` query by version, in resolved order
  - `openWorkflowChange`
  - the conformance rate
- **M3-05** needs the queue name, to enqueue checks for simulated cases.
- **M3-06** needs the reconciler `sweeps` extension point.
- **M3-11** needs the points per check from the consumer logs.

Comment with the deviation-key format.
