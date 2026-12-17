# M4-09: the approved page reads the stored version (live, 2026-12-17)

- **App version:** 12.20.0 (development environment, major 12) for the live approval and reload below, deployed from branch `feat/m4-09-approved-page-version-17-12-2026` (commit `2d58049`) with `forge deploy -e development` + `forge install --upgrade`. Final deployed version **12.23.0** (rebased on M4-07 #134 with the design-review copy fixes; 12.22.0 before the rebase; the same steps render, and the banner now reads "v1 is approved": `live-trodjr-v1-header-12.22.0.jpg`)
- **Site:** dev site `example.atlassian.net`, Jira, as the site admin (project admin on both projects)
- **Result:** after a reload, the page shows the same steps, order, labels, branches and counts as `skill.md` and MCP `get-approved-procedure`, step by step, on both procedures below.
- **Screenshots and the `skill.md` text:** `.review/M4-09/` (gitignored): `live-trodjr-v1-reload-steps.jpg`, `live-trodjr-skillmd-top-12.20.0.jpg`, `live-trodjr-v1-header-12.22.0.jpg`, `live-trodjr-skillmd-steps.png`, `live-trodjr-skill.md`, `live-trod-v2-reload-steps.jpg`

## Why two procedures

The ticket asks for one approval with an edit, an exclusion and an accepted suggestion. On this site:
- The sample procedure (TROD, Refund over policy limit) is the demo state: v2 approved, demo item TROD-51. A new approval there makes v3, and versions are append-only (ADR-0004), so the demo state can't be put back. TROD was not approved again; its stored v2 was reloaded instead. That v2 already carries an accepted comment activity and an owner-decides branch.
- A fresh approval was made on a second project, TRODJR (Task), with an owner label edit and an exclusion. With "Suggest from comments" on, the comment pass read 20 comments on 50 sampled cases and returned **0 suggestions**, so this approval has no suggestion to accept. The toggle was turned back off afterwards.

Between them, the two procedures cover each part of the AC: an owner edit, an exclusion, an accepted activity and a branch. There was **no single approval** that had an edit, an exclusion and an accepted suggestion together. The parity unit test (`src/domain/render/parity.test.ts`) and the `procedure.get` resolver test cover that combination on a fixture version.

## 1. TRODJR · Task: fresh v1 with an owner edit and an exclusion

Steps: Find the procedure (run `9e02b83e…`) → "Done" reworded to **Work closed and checked by the owner** → branch step **In Progress** (owner decides, 30 of 60) excluded → Approve v1 (dialog: "3 steps, 0 splits", "1 edited by you", "1 step you excluded") → back to Procedures → Open (a fresh page load: `procedure.get` 552 ms, `ok`).

| # | Page after reload (label · chip · Jira status · count) | `skill.md` | MCP `get-approved-procedure` |
|---|---|---|---|
| 1 | Backlog · Suggested by LLM · Backlog · 60 of 60 | `1. Backlog · 60 of 60` | `1. Backlog · 60 of 60` |
| 2 | Selected for Development · Suggested by LLM · Selected for Development · 60 of 60 | `2. Selected for Development · 60 of 60` | `2. Selected for Development · 60 of 60` |
| 3 | Work closed and checked by the owner · **Edited by owner** · Done · 60 of 60 | `3. Work closed and checked by the owner · 60 of 60` | `3. Work closed and checked by the owner · 60 of 60` |

"In Progress" is not on the page, in `skill.md` or in MCP. Before this fix, the page drew the run's draft, so the excluded step and the LLM wording came back after a reload (BL-01 7700572617).

## 2. TROD · Refund over policy limit: stored v2 reloaded (unchanged)

| Order | Page after reload | `skill.md` / MCP line |
|---|---|---|
| 1 | Request received · Support team · 60 of 60 | `1. Request received (Support) · 60 of 60` |
| 2 | Check amount · Support team · 60 of 60 | `2. Check amount (Support) · 60 of 60` |
| split | When Amount > 500 → Finance approval · Finance approvals team · 11 of 11 | `3. If Amount > 500: Finance approval (Finance approvals) · 11 of 11` |
| split | Owner decides → Legal review · Legal ops team · 7 of 60 | `4. If the procedure owner decides it applies: Legal review (Legal ops) · 7 of 60` |
| 3 | Refund issued · Finance team · 60 of 60 | `5. Refund issued (Finance) · 60 of 60` |
| 4 | Case closed · Finance team · 60 of 60 | `6. Case closed (Finance) · 60 of 60` |

The accepted activity shows as "Also done (accepted from comments, 6 cases): Review the account's prior refunds", after step "Request received". It matches the `Also done` line under step 1 in MCP. The page numbers spine steps only, and branch steps sit unnumbered under the step they split from, as in the draft view. `skill.md` and MCP number every step. The order is the same.

## Spend

Forge LLM (from the `llm_call` log lines at call time): labelling 1,080 in + 109 out tokens; comment pass 2,438 in + 36 out tokens. On Haiku ($0.50 / $2.50 per 1M tokens) that is about **$0.0021**.

## State left on the site

- TROD: unchanged (v2 approved, TROD-51, Teamwork Graph and Expose tools untouched)
- TRODJR: a new procedure **Task v1** (approved), "Suggest from comments" off. The UI has no retire control, so it stays. It shows in `list-procedures` as a second procedure.
