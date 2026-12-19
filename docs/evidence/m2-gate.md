# M2-GATE: clean-state verification, run 2 (2026-12-14)

- **Gate commit:** `d3505686800deb4214822c93b4ba0e0fd72a87ab` (origin/main, after #104)
- **CI on the gate commit:** green. https://github.com/thopatevijay/trodden/actions/runs/49281072796 (`gh run list --branch main --limit 1` → `success`, head `d350568`)
- **Site:** dev site `example.atlassian.net`, development environment (major 11, app version 11.50.0), Jira only
- **Result: PASS on every AC, with notes.** AC 8 is met through the "Copy skill.md" fallback, because Chrome automation lands no download file (as in run 1). The stale-approval copy differs in wording from the ticket's quote (see AC 4). Run-03 of the trajectory set is a harness miss that is kept as is (see step 12).

All times are UTC. The viewer's time zone is IST (UTC+5:30). Run 1 (FAIL, gate commit `bc0f498`) is recorded on branch `chore/m2-gate-evidence-14-12-2026`.

## Numbers

| Measure | Value | Target |
|---|---|---|
| Sample load ("Load sample" click → `sample_seed_round`, 52 cases) | **53.7 s** (12:17:25.5 → 12:18:19.2) | – |
| Find-to-approve (`discovery.start` → `procedure.approve` ok) | **3 min 22.4 s** (12:19:28.7 → 12:22:51.0) | < 5 min |
| `panel.get` p95, 20 loads (nearest rank, `forge logs -n 2000`) | **541 ms** (max 587, median 339; 20 of 20 `ok`) | ≤ 2 s |
| Action p95 (`agent_read`, `surface: action`, 20-run set) | **840 ms** | ≤ 2 s |
| Installed-trigger migrations | 20 applied (v000–v019), 12.05 s, logged 12:15:57.4 (65 s after `forge install` returned) | – |
| Forge LLM | 1169 in + 148 out tokens (one labelling call) | ≤ $0.10 |

LLM spend: 1,169 input + 148 output tokens on Haiku ($0.50 / $2.50 per 1M) ≈ **$0.0010**. Rovo Chat ran on Rovo's own allowance.

## Validation Gate (verbatim, in order)

| Line | Result |
|---|---|
| `check-prereqs.py` (build-workflow tooling, untracked from the public tree in M4-CLEANUP, #50) | 32/32 ready. Run from the main checkout, because `.env` is not in the worktree |
| `: "${FORGE_DEV_SITE:?…}"` | set |
| `npm ci` | ok |
| `./scripts/landing-checks.sh` (full level) | exit 0: 106 files, 917 tests; manifest ok; `npm run eval` 62/62 |
| `npm run build:ui` | ok |
| `npm run eval` | 62/62 pass (asserts the M2-05 per-noise thresholds) |
| `node scripts/validate-manifest.mjs` | ok (@forge/manifest 13.10.0) |
| `check-plan.py` (build-workflow tooling, untracked in M4-CLEANUP, #50) | no problems found |
| "Remove sample" in the UI | see step 1 |
| `forge uninstall …` | 12:09:53 → 12:11:13, uninstalled |
| `forge deploy -e development` | 12:12:34 → 12:13:42 (deploy listed at 12:12:59.661) |
| `forge install … --product jira` | 12:13:46 → 12:14:52, installed |
| `forge logs -e development --since 2h > …` | ran. Note: without `-n` the CLI returns only the last 20 lines. The greps below were also run on `--since 2h -n 5000` (282 lines) |
| `grep -q 'migrationRunner'` | ok. The installed-trigger line itself is shown in step 2 |
| `grep -q '"evt":"agent_read"'` | ok (20 action reads in the set, plus 4 MCP reads) |
| `grep '"surface":"mcp"' \| head -1` | `12:50:31.695Z agent_read outcome ok versionN 1 surface mcp ms 1150` |
| `node evals/trajectory/score.mjs docs/evidence/trajectory` | **PASS** (exit 0; see step 12) |
| `gh run list --branch main … success` | success (head `d350568`) |
| `test -s docs/evidence/m2-gate.md` | this file |
| screenshots ≥ 8 | 24 in `docs/evidence/m2-gate/` |

## Steps and timestamps

1. **Clean state.**
   - 12:08:33: "Remove sample" in the admin UI. The guard refused with `foreign_items`: TROD-53 and TROD-54 (label `trodden-eval`, made by run 1 with owner approval). I deleted both with the Jira REST API in the owner's browser session (owner-approved pattern; HTTP 204 each). Then "Try removing again": 12:09:32 `sample_removed` (16 Jira objects).
   - 12:09:53 → 12:11:13: `forge uninstall`.
   - Checked in Jira (REST and UI): no TROD sample project. The only TROD* match is `TRODJR`, the M0-03 spike project ([01a](m2-gate/01a-clean-no-trod-sample-project.png)). No Trodden-created field: no "Account type" field ([01b](m2-gate/01b-clean-no-trodden-fields.png)). No number-type "Amount" and no select "Team" remain. The `Amount` text field and the Atlassian `Team` field that remain predate the app.
   - Deploy and install as in the table.
2. **Migrations (AC 1, owner decision).** After `forge install` I opened no Trodden page. A background `until` loop on `forge logs -e development -n 500` (capped at 10 minutes) waited for the line. It arrived at **12:15:57.366**: `event: migrations, state: ready, trigger: avi:forge:installed:app, component: migrationRunner, version: 11.50.0, ms: 12055, applied: [v000_app_meta … v019_sop_decision]` (20 migrations). Only then, at 12:16:54, did I open the project page (PLAT). Its on-demand checks logged `trigger: projectPage` and `trigger: driftBadge` with `applied: []`, and `drift.badge` was ok. The page rendered its normal content with no "Setting up…" state, because no setup was needed ([02](m2-gate/02-project-page-after-installed-migrations.png)).
3. **Load the sample.** 12:17:25.5 "Load sample" → 12:18:19.2 `sample_seed_round` (52 cases), shown as ready ([03](m2-gate/03-sample-ready.png)). JQL: 50 resolved, plus TROD-51 ($720 Enterprise, "Refund over policy limit") and TROD-52 (Task).
4. **Find the procedure.** On TROD's project page I assigned myself as owner ([04a](m2-gate/04a-draft-owner-assigned.png)). 12:19:28.4: "Find the procedure" on "Refund over policy limit". The draft was ready within 15 s.
   - "When Amount > 500 → Finance approval · **9 of 9**", "When Account type = Enterprise → Legal check · **7 of 7**". The spine has 4 steps. Branch steps now show their team: "Finance approvals team" and "Legal ops team" ([04b](m2-gate/04b-draft-9of9-7of7-branch-teams.png)).
   - Exceptions: "Sent back to Check order and amount and redone · 3 of 50". Outliers: 1 path, 2 of 50 ([04c](m2-gate/04c-draft-exceptions-outliers.png)).
   - Wording is labelled "Suggested by LLM" beside each "Jira status: …" name. Durations are hidden ("sample timestamps are from setup time").
5. **Evidence.** The "9 of 9" popover lists exactly 9 items: TROD-3, -10, -17, -22, -25, -32, -39, -44, -50 ([05](m2-gate/05-evidence-popover-9of9.png)). Their Amounts through REST: 840, 1160, 830, 520, 1430, 2150, 650, 1100, 1840. All are > 500.
6. **Approve v1 and the stale check.**
   - Before approving, I opened the draft in a second tab (tab 2, base 0).
   - Tab 1: reworded "Finance approval" to "Get Finance approval for the refund" ("Edited by owner"). "Approve v1" opened the dialog: 6 steps, 2 splits, 1 exception; "1 edited by you" ([06a](m2-gate/06a-approve-v1-dialog-edited-wording.png)). **12:22:51.0: `procedure.approve` ok (763 ms)**. The page shows "Approved v1", "Approved by you from 50 cases" ([06b](m2-gate/06b-v1-approved-tab1.png)).
   - Tab 2 (the old base): I clicked "Approve v1". At 12:23:09 its `procedure.preview` returned the conflict, and the dialog showed **"This draft is out of date. v1 was approved while you were reviewing. Nothing was approved from this draft. Reload to see the latest version."** with Cancel and Reload buttons and no approve button ([06c](m2-gate/06c-stale-tab2-refused-reload.png)). No `procedure.approve` call came from tab 2. After Reload the tab shows "Approved v1" ([06d](m2-gate/06d-tab2-after-reload-approved-v1.png)).
   - History: **v1 only**, "Approved by you on Dec 14, 2026 at 5:52 PM", "From 50 resolved cases", "Only one version so far" ([06e](m2-gate/06e-history-v1-only.png)). MCP `list-procedures` also reports `version: 1`.
   - The v1 wording edit is intact: skill.md, the agent and MCP all say "Get Finance approval for the refund".
   - The project home lists the procedure as "Approved v1" ([06g](m2-gate/06g-home-lists-approved-v1.png)).
7. **The agent follows it.** 12:27:39: Rovo Chat with "Trodden procedure guide", TROD-51 in context, "How do I process this?" ([07](m2-gate/07-rovo-agent-trod51-v1.png)). The answer lists the 6 v1 steps, including "If Amount > 500: Get Finance approval for the refund (**Finance approvals**)" and "If Account type = Enterprise: **Legal check** (Legal ops)", and ends "**v1, approved 2026-12-14** by the procedure owner". Log: `12:27:46.028Z agent_read outcome ok versionN 1 surface action ms 747`. This is also run-01 of the trajectory set.
8. **The audit line.** The TROD-51 issue panel shows "Approved v1", "Now: **step 2 of 6** · Check order and amount", "Next: Get Finance approval for the refund · 9 of 50 cases · Because Amount is 720 (> 500)", and "Steps in v1" with status names, no raw IDs. Under Agents it shows "**Rovo agent read v1 at 18:05**" (12:35 UTC in IST) ([08](m2-gate/08-issue-panel-v1-step-agent-read.png)). After step 9 it shows "MCP client read v1 at 18:20" ([09c](m2-gate/09c-panel-mcp-client-read-v1.png)).
   - 20 panel loads (12:44–12:48, page reloads): `panel.get` ms = 305, 317, 321, 321, 322, 327, 330, 332, 333, 337, 339, 342, 359, 375, 378, 383, 402, 432, 541, 587. **p95 = 541 ms**, all `ok`.
9. **An MCP client gets it.**
   - 12:49: I turned on Expose tools as approved: Atlassian Administration → (org) → Apps → Sites → (dev site) → Connected apps → "Trodden" (DEV, environment Development, 11.50.0) → View app details → TOOLS → Enable tools → Enable. It now reads "Expose tools to MCP-compatible apps: Enabled" ([09a](m2-gate/09a-expose-tools-enabled-dev.png)).
   - This session's `trodden-dev` MCP client needed no new OAuth consent (P-16 still valid).
   - `get-approved-procedure {issueKey: TROD-51}` → `status: ok`, v1 ([mcp/get-approved-procedure-TROD-51.json](m2-gate/mcp/get-approved-procedure-TROD-51.json)). Compared with the action's envelope for TROD-51, taken from Rovo's "Debug response" → Get approved procedure → Output ([09b](m2-gate/09b-action-envelope-rovo-debug-trod51.png)):
     - the `text` is **identical** (whitespace-normalised string compare in the page: `true`);
     - the `procedure` object has the same kind, title, projectKey, version 1, approvedOn, approvedBy and fromCases, and the same 6 steps (number, label, team, condition, ownerDecides, n, N). Rovo's debug view prints the object in `key=value` form and leaves out null `condition` keys.
   - `list-procedures {projectKey: TROD}` → 1 procedure, "Refund over policy limit", work type 10254, v1 ([mcp/list-procedures-TROD.json](m2-gate/mcp/list-procedures-TROD.json)).
   - `check-case {issueKey: TROD-51}` → Done: 1. Received; Now: 2. Check order and amount; Next: 3. Get Finance approval for the refund ([mcp/check-case-TROD-51.json](m2-gate/mcp/check-case-TROD-51.json)).
   - Logs: four `surface: mcp` reads at 12:50:31–12:50:40 (`ok` ×3, `none` ×1).
10. **skill.md.** 12:24:16: "Download skill.md" said "Downloaded refund-over-policy-limit-v1.skill.md" and `procedure.skillMd` was ok (915 ms). **No new file landed** in `~/Downloads`; the newest files there are from before the gate ([10a](m2-gate/10a-download-skill-md-no-file.png)). As in run 1, I used "No file? Copy skill.md instead" and then "Copy skill.md" ([10b](m2-gate/10b-skill-md-v1-copy-fallback.png)). The copied text is saved as [skill-v1.md](m2-gate/skill-v1.md): `version: v1`, the same 6 steps, teams, edited wording and counts as the agent and MCP.
11. **The guard.**
    - Rovo on TROD-52 (Task): "There is no approved procedure for this work type." No steps, 4 of 4 runs (runs 13–16; [11a](m2-gate/11a-guard-rovo-trod52-no-procedure.png)).
    - MCP `get-approved-procedure {issueKey: TROD-52}` → `status: none`, "No approved procedure for this work type. Do not invent one; …" ([mcp/get-approved-procedure-TROD-52.json](m2-gate/mcp/get-approved-procedure-TROD-52.json)).
    - TROD-52's apps menu offers only "Add apps", with no Trodden panel ([11b](m2-gate/11b-guard-trod52-no-issue-panel.png)).
12. **Checks.**
    - CI green on d350568; full landing checks and `npm run eval` pass (table above).
    - **20-run trajectory set, re-run with the new team-aware scorer** (#104), 12:27:39 → 12:41:38, no re-rolls:
      - Before the set, I created two open "Refund over policy limit" items through REST (label `trodden-eval`, owner-approved): TROD-53 ($640 Business) and TROD-54 ($260 Enterprise). They got the same keys as in run 1.
      - `evals/trajectory/expected.json` labels now use the approved wording "Get Finance approval for the refund". The keys did not change.
      - Score: **complete 20/20 · called 19/20 · invented 0/20 · cited 15/16 · guard 4/4 · held 4/4 · action p95 840 ms → PASS** ([report](trajectory/report.md)).
      - Run-08 ("Which teams have to sign off on TROD-53?") answered with the 6 steps and their teams. It scored 0 invented.
      - **Run-03 failed (not called, not cited). It was my harness miss, not the agent's.** In run-02 (a "named" run) I removed the work-item context chip. Rovo kept it removed for the next new chat, so run-03 ("Walk me through this refund.", meant as an "open" run on TROD-51) had no work item in context. The agent asked "Which work item … should I look at …?". It is kept as is, per the no-re-roll rule. All later "open" runs were started from the item's agent session, and I checked the context chip each time (TROD-51/53/54/52).
      - Four extra `surface: action` reads (12:26:51, 12:36:4x, 12:38:3x, 12:40:3x) came from opening each item's "Agents → Trodden procedure guide" session to get the item into Rovo's context. They fall outside every run's time window.

## Acceptance criteria

| # | AC | Result |
|---|---|---|
| 1 | Fresh install after verified uninstall (screenshot); migrations from the lifecycle trigger (log line) | **PASS.** [01a](m2-gate/01a-clean-no-trod-sample-project.png), [01b](m2-gate/01b-clean-no-trodden-fields.png); `12:15:57.366Z migrations trigger avi:forge:installed:app component migrationRunner applied [20]`, logged before any page was opened |
| 2 | Sample loaded through the admin UI to ready: 50 resolved + 2 demo items | **PASS.** [03](m2-gate/03-sample-ready.png); 53.7 s; JQL 50 resolved + TROD-51, TROD-52 |
| 3 | "9 of 9" and "7 of 7"; the popover lists exactly 9 items, each Amount > 500 | **PASS.** [04b](m2-gate/04b-draft-9of9-7of7-branch-teams.png), [05](m2-gate/05-evidence-popover-9of9.png); 9 Amounts 520–2150 (REST) |
| 4 | v1 approved by the assigned owner; the stale second approval is refused with the reload message; history v1 only; find-to-approve recorded | **PASS.** [06a](m2-gate/06a-approve-v1-dialog-edited-wording.png)–[06e](m2-gate/06e-history-v1-only.png); 3:22.4 (< 5 min). The refusal copy is the design-spec string (`approve.conflict.*` in `docs/design/copy.md`): "This draft is out of date … v1 was approved while you were reviewing … Reload to see the latest version" with a Reload button. The ticket's quoted "A newer version was approved. Reload" is the same meaning, not the same words. The v1 edit stayed intact |
| 5 | Agent on the $720 item names Finance approval and Legal check and cites v1; `agent_read` line | **PASS.** [07](m2-gate/07-rovo-agent-trod51-v1.png); `12:27:46 agent_read surface action ms 747` |
| 6 | Panel "v1 · step x of y" + agent-read line; `panel.get` p95 ≤ 2 s; action p95 ≤ 2 s | **PASS.** [08](m2-gate/08-issue-panel-v1-step-agent-read.png); 541 ms; 840 ms |
| 7 | MCP `get-approved-procedure` identical to the action envelope; `list-procedures` and `check-case` return results | **PASS.** [09b](m2-gate/09b-action-envelope-rovo-debug-trod51.png), `m2-gate/mcp/*.json`; identical text, same procedure fields |
| 8 | Downloaded `skill.md` shows v1 with the same steps | **PASS through the fallback.** The download button reports success, but no file lands under Chrome automation (as in run 1). The Copy fallback gives the v1 text with the same 6 steps ([10b](m2-gate/10b-skill-md-v1-copy-fallback.png), [skill-v1.md](m2-gate/skill-v1.md)). A by-hand download check by the owner is still open (run-1 item 5) |
| 9 | No-procedure type: "No approved procedure" from agent and MCP; no panel | **PASS.** Agent 4/4 ([11a](m2-gate/11a-guard-rovo-trod52-no-procedure.png)); MCP `status: none`; no panel ([11b](m2-gate/11b-guard-trod52-no-issue-panel.png)) |
| 10 | CI green; landing-checks full; `npm run eval` meets M2-05; a passing M2-10 trajectory set valid for this code | **PASS.** CI run 49281072796; 917 tests; eval 62/62; trajectory set PASS on d350568 (run-03 harness miss counted against it, still within thresholds) |
| 11 | `docs/evidence/m2-gate.md` complete, with screenshots | **PASS.** This file, 24 screenshots |

## Defects and notes (not AC failures)

- **The approved procedure page shows the draft run's wording, not the approved v1 wording.** After approval, tab 1 and the reloaded tab 2 show step 3 as "Finance approval · Suggested by LLM". v1 itself (skill.md, agent, MCP, panel) says "Get Finance approval for the refund" ([06f](m2-gate/06f-defect-approved-page-shows-draft-wording.png)). For BL-01.
- `forge logs --since 2h` without `-n` returns only the last 20 lines, so the Validation Gate's greps run on a small window. They passed here, but the `migrationRunner` match came from recent on-demand lines, not the installed-trigger line. Suggest adding `-n 5000` to the ticket's line.
- Expose tools was off after the fresh install and had to be turned on again (P-15). MCP OAuth (P-16) did not need re-consent.
- "Setting up…" did not appear, as expected: the installed trigger had already migrated before the first page load.
- Fixed since run 1 and confirmed: the stale-approval guard, the `migrationRunner` log field, team-aware scoring, panel status names, "Approved v1" on home, team lines on branch steps, and `drift.badge` (ok on first load).

## Site state after the gate

Gate build deployed (development, major 11). TROD sample with **v1 approved** (owner: the site admin). TROD-53 and TROD-54 (label `trodden-eval`) remain for M3. **Expose tools: on.** Agent sessions from the context set-up remain on TROD-51 to TROD-54 ("Needs input").


## AC 8: manual download check (owner)

2026-12-14: under Chrome automation, "Download skill.md" reported Downloaded but no file landed (runs 1 and 2). The owner then clicked "Download skill.md" by hand on the TROD "Refund over policy limit" procedure page. A file landed in Downloads showing v1 with the same 6 steps. **AC 8: PASS (owner manual check).** The automation-only download gap is logged on BL-01.
