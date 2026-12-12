---
title: "M2-12 · Issue panel: \"approved vN · step x of y\", agent-read audit line, display condition, p95 ≤ 2 s"
milestone: "M2 · Core Loop"
labels: ["frontend", "backend"]
blocked_by: ["M2-08"]
estimate: "4h"
resources: []
needs: ["P-01"]
---

## Context

Storyboard 2:15 (PROJECT.md §2): "The issue panel shows 'agent read v1 at …'." This puts the
approved procedure where people work, and makes agent governance visible:
[ADR-0013](../../docs/adr/0013-agent-governance.md) requires every agent read to be audited **and
shown on the issue panel**. It serves **Design** and **Potential Impact**.

Relevant decisions:
- [ADR-0010](../../docs/adr/0010-custom-ui.md): the panel uses a **display condition**, so it
  appears only for work types that have a procedure.
- [ADR-0011](../../docs/adr/0011-authorization.md): IDs from `req.context.extension`; BROWSE.
- [ADR-0024](../../docs/adr/0024-stable-ids.md): replay keys on status IDs; an unknown status shows
  "workflow changed since vN", never drift.
- [ADR-0026](../../docs/adr/0026-privacy-and-retention.md): the audit line shows no person's name
  unless the names setting is on.
- The latency budget is p95 ≤ 2 s ([architecture §1](../../docs/architecture.md)).

## Scope

1. **Replay position** (`src/domain/replay/position.ts`, pure): `position(version, caseEvents)` →
   `{ completed: stepKey[], current?: stepKey, skipped: stepKey[], applicable: stepKey[],
   unknownActivity?: activityId }`.
   - A step guarded by a rule counts only when its condition holds for the issue's attributes, using
     M2-02's `evaluate`.
   - "Step x of y" is computed over the applicable steps.

   This module is shared: M2-11's `check-case` and M3-03's conformance replay import it.
2. **Display condition**: when a version is approved or a procedure is retired, M2-08's resolvers
   call `src/adapters/jira/properties.ts`. It writes the project entity property
   `trodden.procedures = { issueTypeIds: [...] }` as the app (an idempotent PUT).
   - `manifest.yml` `jira:issuePanel` gets a `displayConditions` Jira expression that checks the
     issue type against that property, in the form M0-05 or M0-02 verified on the dev site.
   - If M0-05 found that the expression cannot read project properties, the fallback is an issue
     entity property set by the same path. Record which one in the PR.
3. **Resolver** `panel.get` (`src/handlers/resolvers/panel.ts`):
   - The issue ID comes from `req.context.extension.issue`, read as the user.
   - It makes **one** Jira call: the issue plus its changelog for status and the attribute fields,
     with minimal fields.
   - It makes **two** SQL statements: the procedure plus its current version, and the latest
     `agent_read` audit row for this issue.
   - It returns `{ versionN, position, lastAgentRead?: { at, surface, versionN }, retired? }`.
   - No BROWSE returns "not found". It logs `ms`.
4. **Panel UI** (`static/ui/src/pages/issue-panel/`):
   - the header "Approved procedure v1 · step 3 of 5"
   - the compact step list (done, current or upcoming; a skipped step is marked "not done yet"
     without blame)
   - the audit line "Rovo agent read v1 at 10:42". The time is in the viewer's time zone and the
     surface reads "MCP client" or "skill.md download" for those surfaces. A person's name shows
     only with the names setting on
   - "workflow changed since v1" when `unknownActivity` is set
   - "No approved version yet" when a procedure exists without a version
   - loading, error and empty states, built to the M0-09 issue-panel spec, with strings in `en.json`
5. **Latency**: the resolver keeps the call budget above. M2-GATE measures the live p95 (20 loads on
   the $720 item; target ≤ 2 s).

## Out of scope

- The drift badge on the panel (M3-04)
- Conformance verdicts on resolved issues (M3-03)
- Any write to the issue

## Acceptance Criteria

- [ ] `position()` unit tests on the M2-04 ground-truth shapes:
      - a $720 Enterprise case at "Check order and amount" → current = that step, with Finance
        approval and Legal check both in `applicable`
      - a $50 non-Enterprise case → exactly 2 fewer applicable steps than the $720 case
      - an unknown status ID → `unknownActivity` set, with no skipped steps reported
- [ ] `panel.get` with recorded Jira fixtures makes **exactly 1** Jira call and **at most 2** SQL
      statements (spies). No BROWSE → "not found". The issue ID comes only from the context (a
      payload ID is ignored)
- [ ] The latest `agent_read` row is shown with the surface and time. The names setting off → no
      display name in the payload (test)
- [ ] The display-condition property is written on approve and retire. A second write with the same
      set is a no-op (adapter test). `node scripts/validate-manifest.mjs` passes with the
      `displayConditions`
- [ ] The panel renders the header, steps, audit line, "workflow changed", no-version, loading and
      error states from `en.json` (a test per state), and passes `ui-reviewer` against the M0-09
      issue-panel spec
- [ ] `npm run build -w static/ui`, `npm run typecheck`, `npm run lint` and
      `./scripts/landing-checks.sh --fast` pass

## Deliverables

- `src/domain/replay/position.ts` and its test
- `src/adapters/jira/properties.ts`
- `src/handlers/resolvers/panel.ts` and its test
- `static/ui/src/pages/issue-panel/{index,StepProgress,AgentReadLine}.tsx` and tests
- `manifest.yml` (`jira:issuePanel`, `displayConditions`)
- `static/ui/src/i18n/en.json`

## Validation Gate

```bash
set -euo pipefail
npx vitest run src/domain/replay src/handlers/resolvers/panel src/adapters/jira/properties static/ui/src/pages/issue-panel
node scripts/validate-manifest.mjs
grep -A12 'jira:issuePanel' manifest.yml | grep -q displayConditions
npm run build -w static/ui
npm run typecheck
npm run lint
./scripts/landing-checks.sh --fast
```

## Handoff → M2-11, M3-03, M3-04, M2-GATE

Comment with:
- the `position()` API (M2-11's `check-case` and M3-03's replay import it; never fork it)
- the display-condition approach chosen
- the `panel.get` payload

M3-04 adds the drift badge. M2-GATE measures the live p95.
