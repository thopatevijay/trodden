---
title: "M4-09 · Approved page reads the stored version: owner labels, rejections and accepted activities survive a reload"
milestone: "M4 · Submission"
labels: ["frontend", "backend"]
blocked_by: ["M3-GATE"]
estimate: "4h"
resources: ["DEV_SITE"]
needs: ["P-01", "P-02", "P-08", "P-11", "P-12", "P-13", "P-14"]
---

## Context

The M2-GATE run 2 found this defect on 2026-12-14 (BL-01 7700572617;
`docs/evidence/m2-gate/06f*.png`). After approval, the procedure page still renders the **run's
draft** through `getDraft` (`static/ui/src/pages/draft-review/useRun.ts`). It does not render the
**stored version**. So:
- an owner's label edit made at approval disappears after a reload
- so does a step rejected at approval, and an accepted suggestion or activity
  ([ADR-0032](../../docs/adr/0032-accepted-suggestions-in-versions.md))
- the page can show "Suggested by LLM" wording that is not what v1 says

Every agent surface (MCP, `skill.md`, the Rovo action and agent, the issue panel, Teamwork Graph)
is already correct. They render the version through `renderProcedure` (`src/domain/render/`). #113
stores the LLM wording in the version, and #107 fixed the `expected.json` comment. What remains is
the page. The owner decided on 2026-12-17 to **fix it before the video** (BL-01 comment 7790218580).
Scene 1:50 → 2:15 shows the approved v1 next to the agent's answer, so they must agree.

The rule: the version row is the source of truth for what was approved
([ADR-0004](../../docs/adr/0004-append-only-consistency.md),
[ADR-0008](../../docs/adr/0008-llm-for-wording-only.md)). Steps are keyed by status or field ID
([ADR-0024](../../docs/adr/0024-stable-ids.md)), and team and option names follow
[ADR-0031](../../docs/adr/0031-step-team-and-option-names.md).

## Scope

**Backend (`procedure.get`, `src/handlers/resolvers/procedure.ts`)**
- When the procedure has an approved version, the payload carries that version's model, built by
  the **same domain renderer** the served surfaces use (`renderProcedure` or the model under it).
  It is never rebuilt from the run. The model holds:
  - step labels as stored (the owner's edits, or the stored LLM wording)
  - the rejected or excluded steps as stored
  - the accepted activities and suggestions (ADR-0032)
  - branches with their conditions and option names
  - team names and evidence counts (`from_cases`)
- Project and procedure IDs come from `req.context`, and BROWSE is checked as the user (no access
  → "not found", [ADR-0011](../../docs/adr/0011-authorization.md)).
- Response size and time stay within the resolver budget: one SQL read of the version, plus the
  names reads the served render already does.

**UI (the approved view in `static/ui/src/pages/draft-review/`)**
- With an approved version, the page renders the version model: the step list, branches, labels
  and the label source (an owner edit reads "Edited by owner", not "Suggested by LLM"). The run
  draft is not loaded for this view.
- Evidence badges still open the evidence popover from the version's `run_id` (the run the
  version was approved from).
- "Find the procedure again" and a new draft still use the draft view (`getDraft`). Revising to v2
  starts from the draft, as today.
- One step-order source, shared with the issue panel and MCP (the M2-12 reopen in #118).
- Loading, error and not-found states are kept. No durations (ADR-0021).

**Parity test.** One fixture version with:
- an owner label edit
- a rejected step
- an accepted activity
- a categorical branch

Assert that the page model and the `skill.md` / MCP render give the same steps, in the same order,
with the same labels, branches and counts.

**Live check on the dev site.** Load the sample, then "Find the procedure". At approval:
- edit one label
- exclude one step
- accept one suggestion

Approve v1, then reload the page. It must match `skill.md` and the MCP `get_procedure` text step by
step (screenshots plus the `skill.md` text in `.review/M4-09/`). Record it in
`docs/evidence/approved-page-version.md` with the app version.

## Out of scope

- Draft review behaviour before approval
- Version history and compare (they already read versions)
- UI polish on this screen (M4-07)
- New agent-surface behaviour

## Acceptance Criteria

- [ ] The `procedure.get` test covers every case:
  - with an approved version, the payload is the stored version's model (owner label, rejected
    step, accepted activity)
  - with no version, it is unchanged
  - no access → not found
- [ ] The parity test passes: the page model and the served render agree on steps, order, labels,
      branches and counts for the fixture version
- [ ] A UI test reloads the approved view and shows the owner-edited label with an owner label
      source, no rejected step, and the accepted activity; `getDraft` is not called for this view
- [ ] Live on the dev site: after an approval with an edit, an exclusion and an accepted
      suggestion, a reload shows the same steps and labels as `skill.md` and MCP `get_procedure`.
      Evidence is in `docs/evidence/approved-page-version.md`, with the deployed app version
- [ ] The approved view's loading, error and not-found states render in tests. axe reports no
      serious or critical violations at 375, 768 and 1440, light and dark
- [ ] `ui-reviewer` returns **PASS** against `docs/design/screens/draft-review.md` and `approve.md`
- [ ] BL-01 7700572617 is updated to "fixed in #<PR>"
- [ ] `./scripts/landing-checks.sh --fast` passes

## Deliverables

- the `procedure.get` change in `src/handlers/resolvers/procedure.ts`, plus any shared model in
  `src/domain/render/`
- the approved view in `static/ui/src/pages/draft-review/`
- the parity test
- `docs/evidence/approved-page-version.md`

## Validation Gate

```bash
set -euo pipefail
python3 scripts/check-prereqs.py --ticket M4-09
npx vitest run src/handlers/resolvers/procedure src/domain/render static/ui/src/pages/draft-review
npm run typecheck
npm run lint
npm run build -w static/ui
forge deploy -e development --non-interactive
forge install --upgrade --site "$FORGE_DEV_SITE" --product jira -e development --non-interactive
# after the live approval and reload (Chrome), the evidence must exist and name the version
grep -nE 'App version|skill\.md' docs/evidence/approved-page-version.md
./scripts/landing-checks.sh --fast
```

## Handoff → M4-03 (scenes 1:50–2:15 show the stored v1), M4-06, M4-GATE

Comment with the evidence file, the app version, and confirmation that the page and `skill.md`
agree step by step.
