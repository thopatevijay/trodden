---
title: "M3-05 · \"Simulate new work\" on the sample admin page"
milestone: "M3 · Watch & Trust"
labels: ["backend", "frontend"]
blocked_by: ["M2-04", "M3-03"]
estimate: "3h"
resources: ["DEV_SITE"]
needs: ["P-01", "P-02", "P-05", "P-08", "P-11", "P-12", "P-13"]
---

## Context

A judge on an empty site can't wait for real refunds to resolve. "Simulate new work"
([ADR-0021](../../docs/adr/0021-sample-workspace.md)) resolves fresh sample cases **after** approval,
some of them skipping a step, and enqueues their checks. Drift then appears on the judge's own site
in under two minutes (storyboard 3:10: "six refunds skip the legal check"). This serves Presentation
and Technological Implementation. It is real Jira data created on the site, not a mock
(PROJECT.md §9.1).

## Scope

**Domain (`src/domain/sample/simulate.ts`, pure)**

Given the ground truth (M2-04) and the next free seed index, it returns a deterministic batch of
**10 cases, 6 of which skip the legal-check step**. It uses the ground truth's step key, never a
name. Attributes are drawn from the ground truth's ranges, so branch conditions still apply. The
same seed index always gives the same batch.

**Consumer.** Reuse M2-04's seeding consumer and tagging with a `simulate` job kind, carrying
`{projectId, batchSeed}` only. Each case is:
1. created
2. moved through its steps (Plan A statuses or Plan B Stage changes, per M0-02)
3. resolved

It is tagged with its seed index, so the batch is resumable, and "Remove sample" removes it. After
each case resolves, its `{issueId}` goes on M3-03's `conformance` queue (the Jira trigger also fires;
the `check` UNIQUE key makes that harmless). 429 → delayed requeue.

**Resolver (`sample.simulate`)**
- It checks the **site admin as the user** on every call ([ADR-0011](../../docs/adr/0011-authorization.md)).
- It refuses with a clear reason unless the sample is `ready` and its procedure has an approved
  version.
- One batch may be active at a time, guarded by a unique key on (`project_id`, `batchSeed`).
- A second click after completion starts the next batch, with new seed indexes.

**UI.** The sample admin page (M2-04) gets:
- a "Simulate new work" button, with a one-line explanation ("Resolves 10 new sample refunds; 6 skip
  the legal check")
- progress via 2 s polling, and done or error states
- a disabled state, with the reason, when there is no approved version
- strings in the i18n catalogue
- no durations (seed-time timestamps)

**Live proof on the dev site.** Load the sample, approve v1, then simulate. Measure the time from the
last case resolving to the 6th `skipped:<legalCheckKey>` check. Record it in
`docs/evidence/simulate-new-work.md` (case keys, check counts, timings; no personal data).

## Out of scope

- Alert logic and UI (M3-04; the gate proves the alert end to end)
- Configurable batch sizes or skip rates
- Simulating on non-sample projects (refused)

## Acceptance Criteria

- [ ] `npx vitest run src/domain/sample/simulate` passes: 10 cases, exactly 6 skip the legal-check
      key, and the same seed gives the same batch
- [ ] The resolver test:
  - a non-site-admin is refused
  - with no approved version → refused with its reason
  - a duplicate click while a batch is active → no second batch
- [ ] On the dev site, a batch creates 10 tagged, resolved issues in the sample project. Within 2 min
      of the last resolution there are 10 `check` rows for v1, 6 of them with
      `skipped:<legalCheckKey>`. Evidence is in `docs/evidence/simulate-new-work.md`
- [ ] An interrupted batch (consumer killed mid-way, then retried) ends with exactly 10 cases, with
      no duplicates by seed index
- [ ] "Remove sample" also removes the simulated cases (dev site, after the timing run)
- [ ] The button's loading, done, error and disabled states are rendered in tests; axe has no serious
      or critical violations; `ui-reviewer` returns PASS

## Deliverables

- `src/domain/sample/simulate.ts` + tests
- the `simulate` job kind in M2-04's seeding consumer
- `sample.simulate` in `src/handlers/resolvers/sample.ts`
- the button on `static/ui/src/screens/admin/sample/`
- i18n keys
- `docs/evidence/simulate-new-work.md`

## Validation Gate

```bash
set -euo pipefail
python3 scripts/check-prereqs.py --ticket M3-05
npx vitest run src/domain/sample src/handlers/resolvers/sample static/ui/src/screens/admin/sample
npm run typecheck
npm run lint
npm run build -w static/ui
node scripts/validate-manifest.mjs
forge deploy -e development --non-interactive
forge install --upgrade --site "$FORGE_DEV_SITE" --product jira -e development --non-interactive
# after the live run (UI clicks), the evidence must exist and contain the counts
grep -E '10 checks|6 .*skipped' docs/evidence/simulate-new-work.md
./scripts/landing-checks.sh --fast
```

## Handoff

- **M3-GATE** needs the click path and the measured time to the checks.
- **M4-01** and **M4-03** need the exact button text and the expected "6 of 10".
- **M3-04** gets a confirmation that the 6-of-10 shape matches its alert test.

Comment with the measured timings.
