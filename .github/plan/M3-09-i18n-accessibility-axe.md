---
title: "M3-09 · i18n catalogue, accessibility pass, axe in CI"
milestone: "M3 · Watch & Trust"
labels: ["frontend"]
blocked_by: ["M2-07", "M3-02", "M3-04", "M3-08"]
estimate: "4h"
resources: []
needs: ["P-01", "P-07"]
---

## Context

Design is 20% of the score, and the product must work for a team in Lagos, Berlin or Jakarta. The
ADRs set the rules:
- UI strings live in a catalogue, and axe runs in CI ([ADR-0010](../../docs/adr/0010-custom-ui.md)).
- Plain-number thresholds with an optional currency, and times in the viewer's time zone
  ([ADR-0018](../../docs/adr/0018-global-readiness.md)).
- WCAG 2.2 AA (architecture §1).

Earlier frontend tickets put strings in `static/ui/src/i18n/en.json` as they went. This ticket makes
the rules **enforced**, so no later screen can break them, and fixes what the pass finds on the
screens that exist when it runs.

## Scope

**i18n**
- `static/ui/src/i18n/index.ts`: one `t(key, params)` with ICU-style plurals via `Intl.PluralRules`.
  "1 of 1 case", "9 of 9 cases" and so on are built from keys, never concatenated.
- Formatting helpers: `formatNumber` (`Intl.NumberFormat`), `formatDateTime` (the viewer's time zone
  from the Forge context, else the browser), and `formatAmount` (plain number, currency only when the
  optional field is set).
- A pseudo-locale generated at test time (accents plus 40% expansion), never shipped, to catch
  truncation and concatenation.
- `scripts/check-i18n.mjs` fails on:
  - keys used in code but missing from `en.json`
  - unused keys
  - JSX text literals in `static/ui/src` outside tests

  It is wired into `npm run lint`.

**Accessibility pass** on every screen present at run time (home, draft review, approve, history,
issue panel, admin; plus SOP, drift and suggestions if landed):
- visible focus and keyboard order
- popovers and dialogs with focus trap and return (evidence popover, confirm dialogs)
- status never shown by colour alone (verdict chips, Teamwork Graph chips)
- target size ≥ 24 px (WCAG 2.2 2.5.8)
- `prefers-reduced-motion` respected
- headings and landmarks
- live regions for run progress

**axe harness**
- `static/ui/src/test/axe.ts` renders a component in jsdom and fails on serious or critical
  violations. Adding a screen's test is one line.
- Covers every screen × state (empty, loading, error, populated).
- Use `axe-core` (and `jsdom` / `@testing-library/react` if M0-07 didn't add them), pinned to the
  version verified on npm on the day.

**Contrast.** jsdom can't compute contrast, so `scripts/check-contrast.mjs` checks the design tokens'
text/background pairs from `docs/design/` against 4.5:1 for text and 3:1 for UI components, in light
and dark.

**CI.** An `a11y` step in `.github/workflows/ci.yml` (the axe tests, `check-i18n`, `check-contrast`),
cached as the M0-07 CI is.

## Out of scope

- Translating into other languages (content work, per ADR-0018)
- Right-to-left layout beyond using logical CSS properties (backlog if needed)
- Screens built after this ticket. Their tickets add one axe test line each, and the M3 gate runs the
  whole suite.

## Acceptance Criteria

- [ ] `npm run lint` fails on a deliberately added JSX literal and on a missing key, and passes after
      reverting (shown in the PR)
- [ ] `npx vitest run static/ui/src/i18n` passes:
  - plurals for 0, 1 and many
  - dates in two time zones
  - an amount with and without currency
  - pseudo-locale rendering of every screen without thrown errors
- [ ] `npx vitest run static/ui/src --project a11y` (or the harness's test pattern) passes: every
      existing screen × state has no serious or critical axe violations
- [ ] `node scripts/check-contrast.mjs` passes for light and dark tokens
- [ ] The CI run on the PR shows the `a11y` step green, and the whole PR check stays ≤ 5 min
      (architecture §1 feedback-loop budget)
- [ ] Keyboard-only walkthrough notes for each screen are in the PR, and `ui-reviewer` returns PASS
      on the fixed screens

## Deliverables

- `static/ui/src/i18n/{index.ts,en.json}`
- `static/ui/src/test/axe.ts` + per-screen axe tests
- `scripts/check-i18n.mjs`, `scripts/check-contrast.mjs`
- the `.github/workflows/ci.yml` `a11y` step
- accessibility fixes in `static/ui/src/screens/**`

## Validation Gate

```bash
set -euo pipefail
npx vitest run static/ui/src
node scripts/check-i18n.mjs
node scripts/check-contrast.mjs
npm run typecheck
npm run lint
npm run build -w static/ui
grep -n 'a11y' .github/workflows/ci.yml
./scripts/landing-checks.sh --fast
```

## Handoff

- **M3-02, M3-04, M3-05, M3-08** and any later screen add one line each to the axe harness.
- **M3-GATE** runs the full suite.
- **M4-02** needs the accessibility facts (WCAG 2.2 AA, axe in CI) for the README.
