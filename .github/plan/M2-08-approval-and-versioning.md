---
title: "M2-08 · Approval and versioning: owner assignment (admin), guarded INSERT…SELECT, version history + diff"
milestone: "M2 · Core Loop"
labels: ["backend", "frontend", "critical"]
blocked_by: ["M1-05", "M2-07"]
estimate: "6h"
resources: []
needs: ["P-01"]
---

## Context

The owner's approval is the human gate for everything agents follow
([ADR-0013](../../docs/adr/0013-agent-governance.md)). It is storyboard 1:50 "Approve v1", the
**Own** pillar, scoring under **Design** and **Potential Impact**. It must never lose or fork a
version.

Relevant decisions:
- [ADR-0004](../../docs/adr/0004-append-only-consistency.md):
  - versions are append-only rows with UNIQUE (`procedure_id`, `n`)
  - approval is **one `INSERT … SELECT` guarded on `base_n` = the current max(n)**
  - the current version is derived as `max(n)`, never stored as a pointer
  - the version row **is** the approval record
- [ADR-0011](../../docs/adr/0011-authorization.md): only project admins (ADMINISTER_PROJECTS) assign
  owners. Only the owner or a project admin approves, revises or retires. IDs come from
  `req.context`.
- [ADR-0012](../../docs/adr/0012-untrusted-text.md): edited wording is untrusted, capped plain text.
- [ADR-0026](../../docs/adr/0026-privacy-and-retention.md): only account IDs are stored; names are
  shown only behind the owner setting.

## Scope

1. **Owner assignment**:
   - Resolver `procedure.assignOwner({ accountId })`, project admin as the user, through the M1-05
     permission adapter. It updates `procedure.owner_account_id` (a single-row update on the
     procedure row) and writes an audit row with idem key
     `owner:<procedureId>:<accountId>:<epochMinute>`.
   - UI: an Atlaskit user picker in the procedure header, visible to project admins only. It shows
     "Owner: Finance ops lead" or the account's display name per the names setting.
2. **Review edits** in the M2-07 `StepList`:
   - "Edit wording": plain text, ≤ 80 characters, one line, stored as `ownerLabel`.
   - "Reject step": the step is excluded from the version and listed in the approve summary.
   - Edits live in client state and are sent with approve. There is no draft-edit table.
3. **Approve dialog** (`ApproveDialog.tsx`):
   - a summary of the changes against the base version (from the diff, item 6)
   - the evidence count ("from 50 cases")
   - the approver
   - "Agents use this once approved: Rovo · MCP · skill.md"
4. **Approve resolver** `procedure.approve({ runId, baseN, edits })`:
   - Owner or project admin only.
   - It validates the edits against the run's step keys. Unknown keys are rejected, and labels are
     capped.
   - It builds the immutable `steps` JSON in the domain (`src/domain/procedure/version.ts`): step
     keys, activity IDs, labels (owner, else LLM, else deterministic), teams, rules, support,
     evidence keys and rejected keys.
   - It executes **one statement** (`src/adapters/sql/versions.ts`):
     ```sql
     INSERT INTO version (procedure_id, n, steps, approved_by, approved_at, from_cases, run_id, base_n)
     SELECT ?, COALESCE(MAX(n), 0) + 1, ?, ?, ?, ?, ?, ?
     FROM version WHERE procedure_id = ?
     HAVING COALESCE(MAX(n), 0) = ?        -- base_n guard
     ```
     The exact form is chosen to run on Forge SQL and proven by the recorded adapter test. The
     UNIQUE key backstops a race.
   - Zero affected rows, or a duplicate-key error code from `@forge/sql` `errorCodes`, maps to
     `STALE_DRAFT`. The UI shows "A newer version was approved. Reload the draft."
   - On success it writes the `VersionApproved` audit row (idem key `approve:<procedureId>:<n>`)
     and returns `n`.
5. **Retire** (`procedure.retire`), owner or admin: sets `procedure.retired = true` and writes an
   audit row. Delivery then serves "No approved procedure" (M2-09). Re-approving a new version
   clears it.
6. **History and diff**:
   - `src/domain/procedure/diff.ts`: a pure `diff(vA, vB)` by step key, giving added, removed,
     reworded, rule changed, support changed, team changed and reordered.
   - Resolver `procedure.versions`, BROWSE as the user.
   - UI `VersionHistory.tsx`: the list (vN, approver per the names setting, date in the viewer's
     time zone, from N cases) and a two-version diff view.
7. **States**: no versions yet (empty), loading, error, stale conflict and not authorised (the
   controls are hidden; the server still enforces). Strings go in `en.json`.

## Out of scope

- Drift-driven revise, re-confirm and exception (M3-04)
- Teamwork Graph publish on approval (M3-06)
- SOP-derived and comment-derived items (M3-01, M3-08)

## Acceptance Criteria

- [ ] `version.ts` builds the steps JSON from a recorded `run_result` plus edits. Counts and
      evidence come only from the run (an edit cannot change support; test)
- [ ] The SQL adapter test (stubbed `@forge/sql` returning recorded responses) shows:
      - approve issues **exactly one** `execute()` call
      - zero affected rows → `STALE_DRAFT`
      - the recorded duplicate-key error code → `STALE_DRAFT`
      - no `BEGIN` or multi-statement SQL anywhere (`grep`)
- [ ] Two approvals from the same `baseN`: the second returns `STALE_DRAFT` (adapter-level race
      test), and the UI shows the reload message
- [ ] Assign owner: a non-admin gets 403. Approve: neither owner nor admin gets 403. Neither call
      takes a project ID from the payload (resolver tests)
- [ ] An edited label over 80 characters or containing a newline is rejected. An edit naming an
      unknown step key is rejected
- [ ] `diff()` unit tests cover each change kind. `procedure.versions` returns "not found" without
      BROWSE
- [ ] Retire then `getCurrent()` → none; approve v2 → current = 2 and not retired
- [ ] The approve dialog, history, diff and owner picker pass `ui-reviewer` against the M0-09
      approve and history specs, with empty, loading, error and stale states. Strings are in
      `en.json`
- [ ] `npm run typecheck`, `npm run lint`, `node scripts/validate-manifest.mjs` and
      `./scripts/landing-checks.sh --fast` pass

## Deliverables

- `src/domain/procedure/{version,diff}.ts` and tests
- `src/adapters/sql/versions.ts` and its test
- `src/handlers/resolvers/procedure.ts`
- `static/ui/src/pages/draft-review/{ApproveDialog,VersionHistory,OwnerPicker}.tsx`
- `static/ui/src/i18n/en.json`

## Validation Gate

```bash
set -euo pipefail
npx vitest run src/domain/procedure src/adapters/sql/versions src/handlers/resolvers/procedure static/ui/src/pages/draft-review
if grep -rniE '\bBEGIN\b|START TRANSACTION' src/adapters/sql; then echo "no multi-statement transactions (ADR-0004)"; exit 1; fi
npm run build -w static/ui
npm run typecheck
npm run lint
node scripts/validate-manifest.mjs
./scripts/landing-checks.sh --fast
```

## Handoff → M2-09, M2-12, M3-01, M3-03, M3-04, M3-06, M2-GATE

Comment with:
- the `version.steps` JSON schema, and `getCurrent(procedureId)`
- the resolver names
- the `VersionApproved` audit shape

M2-09, M2-11 and M2-12 read the current version. The live race check runs in M2-GATE on the dev
site.
