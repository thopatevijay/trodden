---
title: "M0-09 · Design system and hero-screen specs (ux-designer): home, draft review, approve, drift, history, issue panel, admin"
milestone: "M0 · Recon & Bootstrap"
labels: ["frontend", "docs"]
blocked_by: []
estimate: "4h"
resources: []
needs: []
---

## Context

Design is 20% of the score, and the demo storyboard (`PROJECT.md` §2) is told almost entirely through
seven screens. Every `frontend` ticket builds to `docs/design/` and is judged against it by the
`ui-reviewer` agent, so the specs must exist before M1-03 renders its first screen. The product
promise is **evidence over decoration**: every step shows "n of N cases" and opens its evidence, and
nothing on screen claims more than the data shows (claims discipline, `CLAUDE.md`).
UI decisions are fixed by [ADR-0010](../../docs/adr/0010-custom-ui.md) (Custom UI, React 18,
Atlaskit, polling every 2 s, display condition on the issue panel),
[ADR-0018](../../docs/adr/0018-global-readiness.md) (catalogue strings, viewer time zone, plain-number
thresholds with optional currency), [ADR-0026](../../docs/adr/0026-privacy-and-retention.md) (teams
and roles by default, names only behind a setting), [ADR-0024](../../docs/adr/0024-stable-ids.md)
("workflow changed since vN") and [ADR-0023](../../docs/adr/0023-migrations-on-lifecycle.md)
("Setting up…").

## Scope

Run the **`ux-designer` agent** (`.claude/agents/ux-designer.md`) with this ticket as its brief; it
loads the `frontend-design` skill if installed. The worker reviews the output for completeness
against this ticket, not for taste (the designer never approves its own UI; `ui-reviewer` judges built
screens from M1-03 on).

Inputs the designer must read: `PROJECT.md` §2 (pain, users incl. the **hackathon judge**, journey,
storyboard, pillars) and §9, `docs/architecture.md` §2 (state machines) and §9 (degradation table),
the ADRs above.

**Design system** (`docs/design/README.md`, `docs/design/tokens.md`, `docs/design/components.md`):

- Direction, principles, copy rules (plain language, "n of N cases", never "AI found", never
  adherence percentages, sample data never shows durations)
- Tokens mapped onto **Atlaskit design tokens** (`@atlaskit/tokens`: colour, spacing, typography,
  elevation) for light and dark; only add a custom token with a reason. Status semantics
  (approved, draft, drift open, workflow changed, not enough signal, LLM label vs deterministic label,
  not connected) each defined as **icon + label + colour**, colour-blind safe
- Components: evidence badge ("9 of 9") + evidence popover, step row, branch block ("when Amount > 500"),
  exception list, outlier list, label-source chip (deterministic / suggested by LLM), version pill,
  diff row, run-progress bar with the current stage (collecting → mining → labelling), empty-state
  block, error block with a next action, confirm dialog, per-item accept control (no bulk accept for
  comment/SOP items, ADR-0012). Atlaskit component to use for each where one exists

**Screen specs** in `docs/design/screens/`, each with: purpose and the one job, user, layout at
**375 / 768 / 1440**, components, **every state** (loading, empty, error, partial, success, plus the
screen-specific states below), interactions and keyboard paths, copy with proposed catalogue keys,
accessibility notes (focus order, ARIA, contrast, target sizes), and the storyboard second it serves.

| File | Screen | Screen-specific states |
|---|---|---|
| `home.md` | Project page: procedures per work type, status, owner (role/team by default), "Find the procedure", drift badge | no procedures yet; Setting up… (migrations); not enough signal (< 30 items or < 3 activities); no access → "not found" |
| `draft-review.md` | Hero: steps with evidence, branches, exceptions, outliers, label sources; SOP paste and gaps panel (practised-not-written, written-never-practised, couldn't match) | run in progress (2 s polling); run failed (with reason); LLM unavailable → deterministic labels shown, plainly said; owner decides (no rule found) |
| `approve.md` | Approve v1 / vN dialog: what is approved, evidence summary, approver | stale draft conflict (guarded insert failed → reload); not owner or admin |
| `drift.md` | Drift alert: deviation, k of N recent cases, links to cases; reconfirm / revise / mark exception | workflow changed since vN (not drift); resolved alert |
| `history.md` | Version history and diff between versions, who approved, from how many cases, agent reads | only v1; diff with renamed status (names resolved at read) |
| `issue-panel.md` | "approved vN · step x of y", next step, "agent read v1 at 10:42" | no procedure (panel hidden by display condition); unknown status; p95 ≤ 2 s loading budget |
| `admin.md` | Load / remove sample, Simulate new work, owner assignment, settings (kill switch, show names, drift k/N), health panel (runs, failures, today's spend, pending publications), Teamwork Graph connection status | seeding (resumable, progress); seed failed → resume; sample present from a previous install → adopt or delete; not connected → how to connect; kill switch on |

Also `docs/design/copy.md`: every string from the specs as `key → English`, so M1-03 and M3-09 move
them into `static/ui/src/i18n/en.json` (this ticket does not touch that hot file), with ICU plural
forms for counts.

## Out of scope

- Building any screen or React component (M1-03, M2-07, M2-08, M2-12, M3-02, M3-04, M3-05)
- Editing `static/ui/src/i18n/en.json` (owned by the building tickets)
- Marketing visuals, video frames

## Acceptance Criteria

- [ ] `docs/design/README.md`, `tokens.md`, `components.md`, `copy.md` exist; README records whether the
      `frontend-design` skill was used
- [ ] All seven screen specs exist, and each has layouts at 375, 768 and 1440 and a States section
      covering loading, empty and error plus its screen-specific states from the table
- [ ] Every status in `tokens.md` is defined by icon + label + colour, with contrast ratios ≥ 4.5:1 for
      text and ≥ 3:1 for icons in light and dark (ratios written next to each pair)
- [ ] Every spec maps to the storyboard second(s) it serves; together they cover scenes 1:00–3:40
- [ ] No spec shows durations for sample data, adherence percentages, or person names by default (grep)
- [ ] Every user-visible string in the specs has a key in `copy.md`
- [ ] Produced by the `ux-designer` agent (the PR description says so); the worker's completeness
      check against this ticket's table is in the PR description

## Deliverables

- `docs/design/README.md`, `docs/design/tokens.md`, `docs/design/components.md`, `docs/design/copy.md`
- `docs/design/screens/home.md`, `draft-review.md`, `approve.md`, `drift.md`, `history.md`,
  `issue-panel.md`, `admin.md`

## Validation Gate

```bash
set -euo pipefail
d=docs/design
for f in README tokens components copy; do test -s "$d/$f.md"; done
for s in home draft-review approve drift history issue-panel admin; do
  f="$d/screens/$s.md"; test -s "$f"
  for w in 375 768 1440; do grep -q "$w" "$f" || { echo "$s: no $w layout"; exit 1; }; done
  grep -q '^## States' "$f"
  for st in Loading Empty Error; do grep -qi "$st" "$f" || { echo "$s: no $st state"; exit 1; }; done
  grep -qE '[0-9]:[0-9]{2}' "$f" || { echo "$s: no storyboard time"; exit 1; }
done
grep -qi 'not enough signal' $d/screens/home.md
grep -qi 'Setting up' $d/screens/home.md
grep -qi 'workflow changed' $d/screens/drift.md
grep -qi 'conflict\|reload' $d/screens/approve.md
grep -qi 'not connected' $d/screens/admin.md
grep -qi 'couldn.t match' $d/screens/draft-review.md
if grep -rniE 'adherence ?%|AI found' $d; then echo "forbidden match above"; exit 1; fi
grep -qi '@atlaskit/tokens' $d/tokens.md
grep -qE '[0-9.]+ ?: ?1' $d/tokens.md
```

## Handoff

- **M1-03** builds the first screen (home + a minimal draft view) from `home.md`, `draft-review.md`
  and `copy.md`; it creates the first real `en.json` keys from `copy.md`.
- **M2-07, M2-08, M2-12, M3-02, M3-04, M3-05, M1-04** each build to their spec and pass `ui-reviewer`
  against it.
- **M3-09** uses `tokens.md` contrast pairs and `copy.md` for the i18n and accessibility pass.
- Comment on this issue: the spec list, any open design question left for the builder, and whether
  `frontend-design` was available.
