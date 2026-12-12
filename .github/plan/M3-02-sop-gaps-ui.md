---
title: "M3-02 · SOP gaps UI: paste or upload, confirm each mapping, practised-not-written, written-never-practised, couldn't-match"
milestone: "M3 · Watch & Trust"
labels: ["frontend"]
blocked_by: ["M3-01"]
estimate: "4h"
resources: []
needs: ["P-01"]
---

## Context

Storyboard 1:00 (PROJECT.md §2) ends with "Paste the SOP to show two practised-but-unwritten steps and
one written-but-never-practised step". A judge must grasp it in five seconds: what the team does that
the document doesn't say, and what the document says that nobody does. This serves Design and
Potential Impact.

The screen is built on M3-01's resolvers. The rules:
- Every count shown comes from the domain core ([ADR-0008](../../docs/adr/0008-llm-for-wording-only.md)).
- Every mapping is confirmed **one at a time**, and SOP text is rendered as plain text
  ([ADR-0012](../../docs/adr/0012-untrusted-text.md), [ADR-0022](../../docs/adr/0022-sop-mapping-grammar.md)).

## Scope

The SOP panel on the procedure page, in `static/ui/src/screens/procedure/sop/`, built to the
`docs/design/` spec for draft review and approval (M0-09).

**Input**
- A paste area, plus a file picker for `.md` and `.txt` files ≤ 100 KB, read with `FileReader` and
  sent as text. No other file types.
- On the sample project only, a "Use the sample SOP" action that fills the area from M3-01's export.
- Character and sentence counters, with the caps from M3-01. Over a cap, an inline error.

**Mapping list.** One row per sentence:
- the sentence, shown as plain text (never as HTML or markdown)
- the proposed mapping:
  - a step label, with the deterministic label beside it
  - or an activity + condition rendered from the grammar, e.g. "Manager sign-off when Amount < 100"
- the counts "k of n"
- Confirm, Reject and Change buttons. Change opens a picker of allowed step keys, activities and
  fields (M3-01's manual mapping).

There is no "confirm all".

**Gap summary.** Three groups, counted over confirmed items only, each with an explanatory sentence:
- **Practised, not written**: links to the step's evidence popover (M2-07)
- **Written, never practised**: "0 of n" with the condition
- **Couldn't match**

**States**
- loading (mapping in progress: poll `sop.status` every 2 s, as ADR-0010 does)
- empty (no SOP yet, with a short explanation of what pasting does)
- error (mapping failed: "map by hand instead")
- LLM off or capped: a neutral banner saying that suggestions are unavailable and that manual
  mapping still works

**Other**
- Strings go in `static/ui/src/i18n/en.json`. Numbers are formatted with `Intl.NumberFormat`.
- Keyboard: every action is reachable, and focus returns to the row after a decision.
- A component test renders each state and runs the project's axe check (the M3-09 harness if it
  has landed; otherwise `axe-core` directly, pinned to the version verified on npm on the day).

## Out of scope

- Mapping logic and counts (M3-01)
- Editing the procedure from a gap: the owner edits the draft in M2-07 / M2-08
- Confluence import (ADR-0002)

## Acceptance Criteria

- [ ] `npx vitest run static/ui/src/screens/procedure/sop` passes. It covers:
  - the loading, empty, error, LLM-off and populated states
  - a per-row Confirm, Reject and Change
  - that there is no bulk-confirm control
- [ ] With the recorded M3-01 sample fixture, the summary shows exactly 2 "practised, not written",
      1 "written, never practised" with "0 of n", and the right "couldn't match" count
- [ ] A sentence containing `<img src=x onerror=alert(1)>` and markdown links renders as literal text
      (test)
- [ ] A file over 100 KB, or not `.md`/`.txt`, is refused with an inline error and is never sent
- [ ] No hard-coded user-facing strings in `static/ui/src/screens/procedure/sop` (the i18n check
      from M3-09, or a `grep` for JSX text literals)
- [ ] axe reports no serious or critical violations in every state
- [ ] `ui-reviewer` returns PASS on screenshots at 375, 768 and 1440 px, light and dark, in every state

## Deliverables

- `static/ui/src/screens/procedure/sop/*.tsx` + tests
- new keys in `static/ui/src/i18n/en.json`
- screenshots in `.review/M3-02/` (gitignored)

## Validation Gate

```bash
set -euo pipefail
npx vitest run static/ui/src/screens/procedure/sop
npm run typecheck
npm run lint
npm run build -w static/ui
# no dangerouslySetInnerHTML anywhere in the SOP panel
! grep -rn 'dangerouslySetInnerHTML' static/ui/src/screens/procedure/sop
./scripts/landing-checks.sh --fast
```

## Handoff

- **M3-GATE** needs the click path for the storyboard: paste the sample SOP → 2 + 1 gaps.
- **M4-03** (video) needs the screen's final layout.

Comment with the screenshot paths and the `ui-reviewer` verdict.
