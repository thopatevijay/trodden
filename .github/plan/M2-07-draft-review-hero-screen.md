---
title: "M2-07 · Draft review hero screen: steps, evidence popovers, branches, exceptions, deterministic vs LLM labels"
milestone: "M2 · Core Loop"
labels: ["frontend", "critical"]
blocked_by: ["M0-09", "M2-03"]
estimate: "8h"
resources: []
needs: ["P-01"]
---

## Context

This is the screen judges remember. Storyboard 1:00 (PROJECT.md §2): "Find the procedure" on 50
sample cases, then clicking "9 of 9" opens the evidence. **Design** is 20% of the score and
**Innovation** rests on "evidence per step", so the screen must make every count inspectable.

Relevant decisions:
- [ADR-0010](../../docs/adr/0010-custom-ui.md): Custom UI (React 18, Vite, Atlaskit); the UI polls
  run status every 2 s; strings in the i18n catalogue.
- [ADR-0012](../../docs/adr/0012-untrusted-text.md): LLM labels are shown **beside** the
  deterministic label, never instead of it, and all Jira text renders as text, never as HTML.
- [ADR-0024](../../docs/adr/0024-stable-ids.md): names are resolved when read; evidence for deleted
  or inaccessible issues is marked, and the snapshot count is kept.
- [ADR-0011](../../docs/adr/0011-authorization.md): BROWSE on every read; evidence lists only the
  issues the viewer can see.
- Sample data hides durations (ADR-0021).

Build to the M0-09 spec: `docs/design/` draft review and home screens.

## Scope

1. **Project page route** `static/ui/src/pages/draft-review/`:
   - **Work-type picker and "Find the procedure"**: extends M1-03's list; calls `discovery.start`.
   - **Progress**: polls `discovery.status` every 2 s while the run is active, showing "Collecting
     47 items…", "Finding steps…" and "Wording…". Polling stops on a terminal state.
   - **Header**: "Draft from N resolved items", the date range, and the label source
     ("Wording by Claude Haiku" or "Wording from status names").
2. **Step list** (`StepList.tsx`): ordered spine steps. Each row shows:
   - the label pair: the deterministic name, plus the suggested wording with an "AI wording" lozenge
     when it exists
   - the team
   - the support "n of N" as a button
   - rework loops as a badge ("reopened in 3 cases")
3. **Evidence popover** (`EvidencePopover.tsx`): opened from any "n of N". It lists issue keys and
   summaries, each linking to the issue.
   - It is fetched through the new resolver `draft.evidence({ runId, stepKey | ruleId, page })`,
     which resolves names and keys as the **user**.
   - Issues the viewer cannot see, or that were deleted, show as "1 item not visible to you" or
     "1 item deleted"; the n of N count is kept.
   - It is paginated, 20 per page, and keyboard accessible (focus trap, Esc closes).
4. **Branches** (`BranchView.tsx`): "If Amount > 500 → Finance approval · 9 of 9". The condition is
   rendered with M2-02's `toPlain()`. Numbers use the viewer's locale; a currency appears only if
   the rule has one. Counter-examples are listed in the popover. "Owner decides" shows the counts
   and the note "no single rule explains this".
5. **Exceptions and outliers** (`Exceptions.tsx`): variants below the outlier threshold and rework
   exceptions, each with n of N and evidence. **Shown, never hidden** (ADR-0007).
6. **States**:
   - empty: no work type picked, or no resolved items
   - loading: a skeleton
   - not enough signal: "Needs ≥ 30 resolved items and ≥ 3 steps; found 12 and 2", with
     guidance
   - failed: the error code mapped to copy, with "Try again"
   - LLM fallback: a quiet note giving the reason
   - Durations are hidden when `isSample`.
7. **Resolver** `draft.get` (`src/handlers/resolvers/draft.ts`): returns `run_result` with step and
   field names resolved now, as the user, plus the label pair. IDs come from `req.context`. No
   BROWSE returns "not found".
8. **View model** `static/ui/src/pages/draft-review/model.ts`: pure functions from the resolver
   payload to rows, so the rendering logic is unit-tested without a DOM.
9. All strings go in `static/ui/src/i18n/en.json`. All text renders through React text nodes; no
   `dangerouslySetInnerHTML` anywhere.

## Out of scope

- Approve, edit wording, reject and version history (M2-08)
- The SOP gaps panel (M3-02), and the suggested activities from comments (M3-08)
- The axe CI job (M3-09); run axe through `ui-reviewer` here

## Acceptance Criteria

- [ ] View-model tests on the recorded `run_result` from M2-03's fixture produce:
      - the spine rows in order
      - the branch "Amount > 500 → Finance approval · 9 of 9"
      - the exceptions list
      - the label pair, with `labelSource`
- [ ] `draft.evidence` returns only the issues the user can BROWSE. Hidden and deleted issues are
      counted, not listed, and n of N is unchanged (resolver test with recorded Jira fixtures)
- [ ] `draft.get` with no BROWSE returns "not found" and does not name the owner
- [ ] A status name containing `<script>` or a markdown link renders as literal text (view-model
      and component test). `grep -r dangerouslySetInnerHTML static/ui/src` finds nothing
- [ ] The poller calls `discovery.status` every 2 s while the run is active and stops on
      `drafted`, `failed` or `not-enough-signal` (fake-timer test)
- [ ] `isSample` hides every duration (test)
- [ ] The empty, loading, not-enough-signal, failed and fallback states each render with
      `en.json` copy (test per state). No hard-coded English in the components (grep for JSX text
      literals)
- [ ] `ui-reviewer` passes against the M0-09 draft-review spec, including keyboard use of the
      popover and axe with no serious or critical issues. Screenshots go in `.review/`
- [ ] The production UI build (`npm run build -w static/ui`) succeeds and the bundle-size delta is
      recorded in the PR
- [ ] `npm run typecheck`, `npm run lint` and `./scripts/landing-checks.sh --fast` pass

## Deliverables

- `static/ui/src/pages/draft-review/{index,StepList,EvidencePopover,BranchView,Exceptions,model}.tsx|ts`
  and tests
- `src/handlers/resolvers/draft.ts` and its test
- `static/ui/src/i18n/en.json` keys

## Validation Gate

```bash
set -euo pipefail
npx vitest run static/ui/src/pages/draft-review src/handlers/resolvers/draft
if grep -rn dangerouslySetInnerHTML static/ui/src; then exit 1; fi
npm run build -w static/ui
npm run typecheck
npm run lint
./scripts/landing-checks.sh --fast
```

## Handoff → M2-08, M3-02, M3-08, M3-09, M2-GATE

Comment with:
- the component tree, and the resolver names and payloads
- the `ui-reviewer` verdict

M2-08 adds the Approve, Edit wording and Reject controls to `StepList`. M3-02 and M3-08 add panels
to this page. M3-09 runs axe in CI on it.
