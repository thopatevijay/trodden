---
title: "M4-07 · UI polish leftovers from M3-09: icons, flags, modal confirms, focus, kill-switch banner, panel gaps"
milestone: "M4 · Submission"
labels: ["frontend"]
blocked_by: ["M3-GATE"]
estimate: "6h"
resources: []
needs: ["P-01", "P-08"]
---

## Context

M3-09 (the accessibility and i18n pass) shipped axe-clean screens. Its PR #111 fixed part of the
polish, but the `ui-reviewer` items logged on BL-01 across M1 to M3 are still open. The owner decided
on 2026-12-17 (BL-01 comment 7790218580, after sweep M3 #120) to do **one polish ticket for all of
them, before the freeze, with a ui-reviewer pass**. The demo video (M4-03) records these screens,
so this lands before it. It serves **Presentation**: the screens should match `docs/design/` in
component fidelity, not only in states and copy.

Every item is a BL-01 entry (`gh api repos/thopatevijay/trodden/issues/comments/<id> --jq .body`).
Read each one for its exact numbered items before building:

| BL-01 entry | Found in | Area |
|---|---|---|
| 7655421545 | M3-07 | Show-names toggle: focus while saving, skeleton height, flag on save, error title size |
| 7655543339 | M1-03 | Home: progress count, row meta, status icons, empty and section messages, "How it works" at 768 |
| 7656102580 | M2-04 | Admin sample section: modal confirms, notice icons, skeleton contrast, 375 rhythm, primary Retry |
| 7656158754 | M1-04 | Health panel: icons, section messages, hidden sections while setting up, `common.at`, h1, copy |
| 7656685616 | M2-07 | Draft review: anchored evidence popover, progress bar, branch numbering, skeleton, icons |
| 7657530499 | M2-08 | Approval flag and approver meta, owner header, history select/connector, dialog loading |
| 7667467883 | M2-12 | Issue panel: team lines, evidence popover, view-procedure link, up to 3 reads, refresh, icon |
| 7667482806 | M2-06 | The global kill-switch banner (`common.killSwitch.banner`) on every Trodden screen |
| 7667560783 | M2-06 | Kill-switch toggle label, modal confirm, lozenge icon, flag, spend-capped copy, skeleton |
| 7667640726 | M2-12 | Issue panel: badge icons, current-step tag, 375 layout, owner-decides body, loading caption |
| 7676978908 | M3-05 | Simulate: focus after the batch, "View drift" link, icons, health rail "Draft" label, gaps |
| 7677430305 | M3-04 | Drift: modal confirm, flag, case summaries, home drift column and link, panel drift link |
| 7689308775 | M2-11 | skill.md and MCP messages: widths, icons, header refresh on none, focus captures, copy |
| 7693190743 | M3-06 | History Teamwork Graph chip: icons, reason line, Retry wording, copy, chevron |
| 7693330967 | M3-08 | Open parts only: (b) Dismiss appearance after a failed save, (d) the label-source chip icon |
| 7704107095 | M3-09 | Open parts only: 1, 2, 4, 6, 7, the rest of 8, and 9 |

Several items repeat across entries (status-badge icons, section-message icons, modal confirms,
flags, skeleton contrast). Build each shared piece once, in `static/ui/src/components/`.

## Scope

1. **Triage first.** Before building, list every numbered item from the table on the issue. Mark
   each one *open*, *already fixed* (cite the PR, for example #111, #113, #114) or *moved* (see Out
   of scope). Do not rebuild what is already fixed.
2. **Shared components** (`static/ui/src/components/`):
   - status-badge icons per `docs/design/tokens.md` §4: `check-circle`, `edit`, `cross-circle`,
     `warning`, `error`, `data-flow`, `power-plug`, `link`, `chart-bar`, `ai-generative-text-summary`
   - section-message icons for every `Message` appearance
   - a flag (toast) pattern for save and approval success
   - a modal confirm per components.md §12, replacing the inline `role="alertdialog"` panels (admin
     sample remove/delete, kill switch, drift decision)
   - one focus-ring token everywhere (`color.border.focused`), inset where it would pass the gutter
   - a skeleton that is visible in both themes and sized to the loaded content
3. **Icons package.** Icons may use `@atlaskit/icon` (core icons). Before adding it:
   - verify the version and licence on npm (`npm view @atlaskit/icon version license`). It must be
     open source, and not AGPL
   - pin it exactly in `static/ui/package.json`
   - check that it renders under the Forge Custom UI CSP with no `unsafe-inline` (the reason M1-03
     and M2-07 avoided emotion-styled Atlaskit components)
   - if it needs `unsafe-inline`, stop and use inline SVG of the same core glyphs instead, with an
     ADR note. Do not change the CSP without an ADR
   `package.json`, `package-lock.json` and `static/ui/src/i18n/en.json` are hot files: rebase
   before the PR.
4. **Screen items**, each from its BL-01 entry: home, draft review, approve dialog, history, drift,
   SOP, suggestions, skill.md / MCP, the issue panel, and the admin page (health, sample, settings).
   This includes:
   - the global kill-switch banner (7667482806). It reads `getKillSwitch()` through an existing
     resolver payload, with no new Jira call
   - the issue-panel gaps in 7667467883 that fit the panel's budget: items 1, 2, 4, 5, 6.
     Item 3 (the view-procedure link and owner actions) needs a verified Jira route and one more
     Jira call: build it only if the route is verified, otherwise record why on the issue
5. **i18n.** Every new string goes in `static/ui/src/i18n/en.json` with its copy in
   `docs/design/copy.md`. Narrow `skill.downloaded` per claims discipline (7689308775 item 5).
6. **Spec sync.** Where an item is resolved by changing the spec rather than the UI, edit
   `docs/design/` in the same PR and say so on the issue.

## Out of scope

- The admin Teamwork Graph status block, its Retry, and `admin.twg.step3` (7692993890 and
  7693190743 item 7): **M4-08**
- The approved page reading the stored version (7700572617): **M4-09**. This ticket must not change
  what the approved page renders. Visual polish on the same screen (the approver meta, 7657530499
  item 1) is fine; rebase on M4-09 if it lands first
- A history "Agent reads" section (7693044622): accepted, not built (owner, 2026-12-17)
- The full two-column drift.md screen (7677430305 item 6): documented in the HLD, not built
- The owner-team data-model column (7657530499 item 2): it needs a schema decision. Use the
  "Owner assigned" copy only
- Any backend change beyond what an item needs to read data already in a resolver's payload

## Acceptance Criteria

- [ ] The triage table is on the issue: every numbered item from the 16 entries is marked open,
      already fixed (with the PR) or moved (with the ticket)
- [ ] Every *open* item is fixed or has a recorded reason. Each BL-01 entry gets a status update
      (`fixed in #<PR>` or what remains, and why)
- [ ] Status badges and section messages show the tokens.md §4 icons on every screen. No dot or
      text-glyph badges remain (`grep` below)
- [ ] Confirms are modal dialogs with a focus trap, Esc closes them, and focus returns to the
      trigger (tests). Save and approval success use the flag pattern
- [ ] The kill-switch banner shows on the project page, draft review, history and the issue panel
      when the switch is on, and is hidden when it is off (tests)
- [ ] One focus-ring colour across buttons, rows, badges, links and toggles. Tab order matches the
      visual order in the approve dialog footer and the evidence popover (tests)
- [ ] If `@atlaskit/icon` is added: pinned exactly, licence recorded on the issue (not AGPL),
      `npm run build -w static/ui` passes, and the icons render on the dev site under the Forge CSP
      (one screenshot)
- [ ] Every new string is in `en.json` and `copy.md`; the i18n and pseudo-locale tests pass
- [ ] axe reports no serious or critical violations in the jsdom harness
      (`static/ui/src/test/screens.a11y.test.tsx`) for every screen and state, at 375, 768 and 1440,
      light and dark
- [ ] `ui-reviewer` returns **PASS** against `docs/design/` on screenshots of every changed screen
      (the reviewer is never the builder; screenshots in `.review/M4-07/`)
- [ ] `./scripts/landing-checks.sh --fast` passes

## Deliverables

- shared icon, flag, modal-confirm, focus and skeleton pieces in `static/ui/src/components/`
- the screen changes under `static/ui/src/pages/` and `static/ui/src/screens/`
- `static/ui/src/i18n/en.json` and `docs/design/copy.md` keys
- `static/ui/package.json` and `package-lock.json` (only if `@atlaskit/icon` is added)
- spec edits in `docs/design/` where an item is resolved in the spec
- the triage table and the BL-01 status updates (issue comments)

## Validation Gate

```bash
set -euo pipefail
python3 scripts/check-prereqs.py --ticket M4-07
# only if @atlaskit/icon was added: version pinned, licence not AGPL
if grep -q '"@atlaskit/icon"' static/ui/package.json; then
  npm view "@atlaskit/icon@$(node -p "require('./static/ui/package.json').dependencies['@atlaskit/icon']")" license \
    | tee "$TMPDIR/m4-07-icon-licence.txt"
  ! grep -qi agpl "$TMPDIR/m4-07-icon-licence.txt" || exit 1
fi
npx vitest run static/ui/src
npm run typecheck
npm run lint
npm run build -w static/ui
# no empty CSS-dot badge icons left (today's StatusBadge renders <span className="badge-icon" ... />)
! grep -rnE 'className="badge-icon"[^>]*/>' static/ui/src --include='*.tsx' || exit 1
./scripts/landing-checks.sh --fast
```

## Handoff → M4-03 (the video records the polished screens), M4-06 (release contains it), M4-GATE

Comment with the triage table, the ui-reviewer verdict, the `@atlaskit/icon` decision (version and
licence, or inline SVG and why), and every BL-01 entry's new status.
