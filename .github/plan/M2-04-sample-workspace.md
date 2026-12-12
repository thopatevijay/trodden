---
title: "M2-04 · Sample workspace: M0-02 schema, ~50 seeded cases with ground truth, resumable, tagged, adopt/remove, runtime key"
milestone: "M2 · Core Loop"
labels: ["backend", "frontend", "critical", "blocker-risk"]
blocked_by: ["M0-02", "M1-05"]
estimate: "8h"
resources: ["DEV_SITE"]
needs: ["P-01", "P-02", "P-05", "P-08", "P-11", "P-12", "P-13"]
---

## Context

Judges' sites have no refund project, and a judge who cannot see the core loop in five minutes
scores **Technological Implementation** and **Presentation** low. The storyboard (PROJECT.md §2,
1:00–2:55) starts from "Load sample".

[ADR-0021](../../docs/adr/0021-sample-workspace.md) fixes the design:
- a company-managed business project created **as the admin user**, with a key chosen at runtime
  (TROD, TROD2…)
- global fields Amount, Account type and Team
- Plan A (a seeded workflow with real statuses) or Plan B (steps recorded as changes to a "Stage"
  select field); **M0-02 decided which**, and this ticket follows that decision
- about 50 cases seeded from a ground truth through the queue
- the team set from the Team field at each step
- every object tagged, so seeding resumes and a reinstall can adopt or delete

[ADR-0011](../../docs/adr/0011-authorization.md): seeding and removal check that the caller is a site
admin, as the user, on every call. [ADR-0005](../../docs/adr/0005-async-pipeline.md): the queue
carries only IDs. PROJECT.md §9.1: this is real Jira data on the site, not a mock. The data is
fictional, uses teams rather than people, and contains no personal data. Timestamps are seed-time,
so durations are hidden for sample data.

## Scope

1. **Ground truth** (`src/domain/sample/refund-ground-truth.ts`, pure, shipped in the bundle):
   "Refund over policy limit", **50 resolved cases**, generated deterministically from a seed.
   - **Spine** for every case: Received → Check order and amount (team Support) → Issue refund
     (team Finance) → Done.
   - **Finance approval** (team Finance approvals) on exactly the **9** cases with Amount > 500.
     This gives the storyboard's "9 of 9".
   - **Legal check** (team Legal ops) on exactly the **7** cases with Account type = Enterprise.
   - **31** cases with Amount < 100. M3-01's "manager sign-off under $100: 0 of 31" uses them.
   - **3** "Partial refund after a 2nd complaint" exceptions: a reopen and rework.
   - **Amounts** are plain numbers, with currency USD on the Amount field metadata only
     ([ADR-0018](../../docs/adr/0018-global-readiness.md)).
   - `plan.ts` maps a seed index to a case spec: attributes plus an ordered list of (activity, team).

   These numbers are the expected values in the judges' guide. Changing them is a decision for the
   owner, not for a worker.
2. **Demo items**, unresolved and tagged:
   - one **$720 Enterprise refund** (the storyboard's "after" item)
   - one item of a **second work type that has no procedure**, for the 2:55 guard (e.g. the
     project's default Task: "Vendor payment exception")
3. **Admin page** (`jira:adminPage`, `static/ui/src/pages/admin/SampleWorkspace.tsx`), with
   "Load sample", "Resume", "Remove sample" and progress ("Seeding 23 of 50").
   - States: none, seeding, ready, failed (resumable), removing, removed.
   - Every state has an empty, a loading and an error view, built to `docs/design/` (M0-09 admin
     spec).
   - Strings go in `static/ui/src/i18n/en.json`.
4. **Resolvers** (`src/handlers/resolvers/sample.ts`): `sample.status`, `sample.load`,
   `sample.resume`, `sample.remove` and `sample.adopt`.
   - Each checks site admin **as the user** on every call, through the M1-05 permission adapter.
   - `load` picks the first free key (TROD, TROD2, …).
   - Using M0-02's recorded calls, it creates the project and the global fields Amount (number),
     Account type (select) and Team (select). Under Plan A it also creates the workflow; under
     Plan B, the Stage field. All of this runs as the admin user.
   - It records `sample {project_id, key, seed_index, ground_truth}` in SQL.
   - It pushes `{ projectId }` to `sample-queue`.
5. **Seed consumer** (`src/handlers/consumers/sample-seed.ts`):
   - It reads `seed_index`, creates the next batch of cases and walks each through its steps.
   - Each step is a transition (Plan A) or a Stage change (Plan B), with Team set at that step.
   - Then it resolves the case, advances `seed_index` and requeues `{ projectId }`.
   - Every issue gets the label `trodden-sample` and an entity property
     `trodden.seed = { index, sampleProjectId }`. A resumed run skips indexes already present, so
     no duplicates.
   - Writes are paced under the per-issue write limit (20 per 2 s, from M0-03 notes).
   - 429 handling reuses M2-03's requeue.
6. **Adopt and remove**: on install or upgrade, if a tagged project exists and there is no `sample`
   row, the admin page offers "Adopt" or "Remove". Remove deletes only tagged issues, then the
   project, then the fields Trodden created (recorded IDs only). Each delete is idempotent.
7. **Sample flag**: procedures on the sample project expose `isSample: true`, so M2-07 hides
   durations.

## Out of scope

- "Simulate new work" (M3-05)
- SOP text for the sample (M3-01)
- Running discovery (M2-03); this ticket only creates history

## Acceptance Criteria

- [ ] Ground-truth unit test: 50 cases; Finance approval on exactly the 9 cases with Amount > 500;
      Legal check on exactly the 7 Enterprise cases; 31 with Amount < 100; 3 rework exceptions. The
      same seed gives deep-equal output
- [ ] `buildDraft()` (M2-02) on the ground truth converted to an `EventLog` returns the spine,
      `amount gt 500` with support 9 of 9, and `accountType eq Enterprise` with support 7 of 7
- [ ] A non-site-admin calling any `sample.*` resolver gets a 403-style error, and nothing is created
      (unit test through the permission adapter)
- [ ] Queue bodies carry only `projectId` (test)
- [ ] **Live (DEV_SITE)**: "Load sample" from the admin page on the dev site reaches `ready`.
      - JQL `project = <key> AND labels = trodden-sample AND resolution IS NOT EMPTY` returns 50.
      - The $720 Enterprise item and the second-work-type item exist unresolved.
      - Record the wall time in the PR (target ≤ 5 min).
- [ ] **Live**: kill the seed run halfway (disable the consumer by redeploying mid-run, or force a
      failure flag), then "Resume". The run ends with exactly 50 resolved cases and no duplicate
      `trodden.seed.index`
- [ ] **Live**: "Remove sample" deletes the tagged issues, the project and the created fields. A
      second load picks the freed key or the next free one (TROD2 if TROD is taken by a non-sample
      project)
- [ ] **Live**: after `forge uninstall` and a reinstall, the admin page offers Adopt or Remove for
      the tagged project, and both work
- [ ] The admin page shows the none, seeding, ready, failed, removing and removed states with copy
      from `en.json`, and passes `ui-reviewer` against the M0-09 admin spec
- [ ] `npm run typecheck`, `npm run lint`, `node scripts/validate-manifest.mjs` and
      `./scripts/landing-checks.sh --fast` pass

## Deliverables

- `src/domain/sample/{refund-ground-truth,plan}.ts` and tests
- `src/handlers/resolvers/sample.ts`
- `src/handlers/consumers/sample-seed.ts`
- `src/adapters/jira/admin.ts` (project, field and workflow creation as the user)
- `src/adapters/sql/sample.ts`
- `static/ui/src/pages/admin/SampleWorkspace.tsx`
- `static/ui/src/i18n/en.json` keys
- `manifest.yml` (admin page, `sample-queue` consumer)
- `docs/evidence/sample-load.md`: live timings, counts and screenshots

## Validation Gate

```bash
set -euo pipefail
npx vitest run src/domain/sample src/handlers/resolvers/sample src/handlers/consumers/sample-seed
npm run typecheck
npm run lint
node scripts/validate-manifest.mjs
./scripts/landing-checks.sh --fast
python3 scripts/check-prereqs.py
forge deploy -e development --non-interactive
# after "Load sample" reaches ready on the dev site:
: "${FORGE_DEV_SITE:?}"
forge logs -e development --since 30m | grep -c '"sample-seed"'
test -s docs/evidence/sample-load.md
```

## Handoff → M2-GATE, M3-01, M3-05, M4-01

Comment with:
- the runtime key used on the dev site
- the ground-truth numbers (9 of 9, 7 of 7, 31 under 100, 3 exceptions)
- the keys of the two demo items
- the load wall time
- the resolver names

M2-GATE loads the sample through the UI. M3-05 reuses the seed consumer for "Simulate new work".
M4-01 copies the expected numbers into JUDGES.md.
