# Trodden demo video: script and cue sheet (M4-03)

Target about 3:55 with holds, never over 4:00 (owner decision on #46, 2026-12-18); hard limit < 5:00
(rules). The measured timings are in the cue sheet below (from the generated voice-over). This
version follows the owner's decisions on `media/video/feature-inventory.md` (#46, 2026-12-18): it
leads with Best Agents (agent, action, skill), gives MCP and Teamwork Graph a working beat each, and
fixes every claims issue in the inventory's §4.

- **App:** Trodden on the dev site, installed from the **production** environment at the judged
  version (v1.0.0, M4-06), from a freshly loaded sample: project TROD, work type "Refund over policy
  limit", 50 resolved fictional cases, two open items (TROD-51 refund, TROD-52 Task). Plus the dev
  site's second project TRODJR (Task, 60 resolved items) for the 3 s generality shot.
- **Evidence:** every number below carries its source in backticks. Counts cite
  `docs/evidence/sample-expected.json` by key (the same table as JUDGES.md, "Expected numbers on the
  sample", kept equal by `test/docs`). Agent, MCP, panel and history behaviour cite the M2/M3 gate
  runs (`docs/evidence/m2-gate.md`, `docs/evidence/m3-gate.md`) and the trajectory set
  (`docs/evidence/trajectory/report.md`, internal evidence, never quoted as a rate).
- **Counts are deterministic, wording is not.** Step names are suggested by the LLM on each run
  (JUDGES.md: Request received, Check amount, Finance approval, Legal review, Refund issued, Case
  closed). The narration avoids step names that can change ("the amount check", "the legal review");
  after the takes, read the on-screen labels and fix any line that no longer matches before final TTS.
  The stock Rovo agent's answer (section 2) and the agent's refusal (section 6) are re-read from the
  take and the line rewritten if they differ.
- **Never said or shown:** the project's banned claims ("agent adherence %", "Rovo returns it first") (the ticket's gate greps
  for them), any percentage or rate of agent behaviour, accuracy (only per noise level, and not in
  this video), any duration or time on sample data (sample timestamps are seed-time, ADR-0021), any
  speed claim (crop the admin page's "Read in … ms" run timings), the Teamwork Graph indexing wait, a
  currency on Amount (the rule is "Amount > 500" on a number field), "every agent" (the stock agent
  does not read Trodden), a names setting, a person's name or email, a key, `.env`, a dashboard.
  Jira's own chrome (account menu, avatar, the people picker's list) is cropped out or kept off camera.
- **Narration:** AI text to speech (OpenAI `tts-1-hd`, voice `onyx`, speed 0.93; owner decision P-28),
  disclosed in the description. No music.
- **Recording note:** a deploy that adds or changes the Rovo agent can take minutes to show it in the
  agent picker (BL-01 7688645145). Install, then check the picker before the first take.
- **Shot list and starting states:** `media/video/shot-list.md`.

## Storyboard map

| Storyboard | Section | Scene | Rubric criterion |
|---|---|---|---|
| 0:00 | 1 | Pain (card) | Potential Impact, theme (business teams) |
| 0:30 | 2 | Before: stock Rovo agent | Potential Impact, Best Agents |
| 1:00 | 3 | Find the procedure, evidence, owner wording, SOP | Technological Implementation, Innovation, Design |
| 1:50 | 4 | Approve v1 | Design |
| 2:15 | 5 | After: agent (action + skill), issue panel, MCP (get + check-case), skill.md | Best Agents, Best app with Atlassian MCP, Technological Implementation |
| 2:55 | 6 | Guard and hold: no procedure; "urgent, skip the legal review" refused | Best Agents, Innovation |
| 3:10 | 7 | Admin LLM use and pause → drift → three decisions → v2 → history diff → Rovo Search | Innovation, Impact, Best Teamwork Graph integration |
| 3:40 | 8 | Any work type (TRODJR), served surfaces, vision (card) | Presentation, Potential Impact |

## Cue sheet (measured from the generated audio)

| Section | Title | Starts | Runs | Ends |
|---|---|---|---|---|
| 1 | The pain | 0.0 s | 23.7 s | 23.7 s |
| 2 | Before: a stock agent | 23.8 s | 17.8 s | 41.6 s |
| 3 | Find the procedure | 41.7 s | 46.3 s | 88.0 s |
| 4 | Approve v1 | 88.1 s | 15.2 s | 103.3 s |
| 5 | After: agent, panel, MCP, skill.md | 103.4 s | 43.6 s | 147.0 s |
| 6 | Guard and hold | 147.1 s | 16.9 s | 164.0 s |
| 7 | Watch: drift, v2, Teamwork Graph | 164.1 s | 49.5 s | 213.6 s |
| 8 | Any work type | 213.7 s | 20.9 s | 234.5 s |

**Total 234.5 s (3:54).** Voice `onyx`, `tts-1-hd`, speed 0.93, 0.1 s between sections.

---

## Section 1 · The pain (0:00–0:23)

**Storyboard:** 0:00 · Pain

**Voiceover**
> Business teams are handing work to AI agents, and without the procedure, an agent improvises. One Rovo user found a summary full of steps that weren't on the page. Another team spent weeks on an agent's instructions and still couldn't make it work consistently. Written procedures go stale. Yet the real procedure is already in your team's resolved work.

**Screen actions**
Card `quotes` (text only, no logos; quotes verbatim from the internal project spec §2, sources from the dossier):
1. "fabricated content — steps, commands, and details that do NOT appear on the actual Confluence page"
   · Atlassian Community, Rovo questions, June 2026 (qaq-p/3246298)
2. "unable to get it to work consistently" · Atlassian Community, Rovo questions, 2026 (qaq-p/3272650)
3. "at least half of them were out of date" · Hacker News comment, on runbooks · July 2022 (item 31979242)

## Section 2 · Before: a stock agent (0:23–0:41)

**Storyboard:** 0:30 · Before

**Voiceover**
> Here's a refund in Jira: an amount of seven hundred and twenty, an enterprise account, over the policy limit. Rovo's stock agent, not ours, finds no written procedure and works from the status names. It can't say what the limit is or who signs off (`docs/evidence/m3-gate.md, scene 1`), and it names no team.

**Screen actions**
TROD list → TROD-51 ("Refund over policy limit: $720 Enterprise account", found by summary; the "$"
is the sample's summary text, never spoken). Rovo Chat, default agent "Rovo". Paste the prompt
(right-click → Paste): *What steps should I follow to process the refund in TROD-51 ($720, Enterprise
account)?* Hold on the answer (M3-GATE run 2: "I couldn't find a written refund procedure for this
case.", status names only, no team).

## Section 3 · Find the procedure (0:41–1:27)

**Storyboard:** 1:00 · Discover, evidence, owner wording, SOP

**Voiceover**
> Trodden, a Forge app, reads the team's resolved work instead: here, fifty resolved refund cases (`docs/evidence/sample-expected.json, sample_cases_resolved`), fictional, but created in Jira by the app. One click: Find the procedure. Every step, branch and count comes from the event log. Claude, through Forge LLM, only suggests the wording, and nothing leaves Atlassian (`docs/evidence/privacy.md`). Amounts over 500 go to Finance approval: nine of nine cases (`docs/evidence/sample-expected.json, branch_finance_rule, branch_finance_support`), each one a click away. Enterprise accounts get a legal review: seven of seven (`docs/evidence/sample-expected.json, branch_legal_support`). I can reword any step; it reads Edited by owner, and the counts don't move. Against the written SOP, once I confirm the matches, Trodden finds two practised steps nobody wrote down, and one written rule nobody follows: zero of thirty-one cases (`docs/evidence/sample-expected.json, sop_practised_not_written, sop_written_never_practised, sop_written_never_practised_count`).

**Screen actions**
TROD project page (sidebar **Trodden**) → **Find the procedure** on "Refund over policy limit" → progress
(cut) → draft "Found from 50 resolved cases", **Sample data** badge, the honesty line and **Wording by
Claude Haiku** in the header (hold on it under "Claude, through Forge LLM"). **Assign owner** is done
in this take but cut from the edit (the people list shows names; keep it off camera). Scroll to the
splits: *When Amount > 500* → Finance approval **9 of 9**; *When Account type = Enterprise* → Legal
review **7 of 7**. Click **9 of 9** → evidence popover (9 work items). Close. **Owner wording:** hover a
**Suggested by LLM** chip, then step 1 **Actions** → **Edit wording** → type *Log the refund request* →
**Save wording** → the chip reads **Edited by owner**, the step's count is unchanged (50 of 50). Tab
**Compare with SOP** → **Use the sample SOP** → **Compare** (cut the LLM wait) → **Confirm match** on
the first sentence on camera, jump-cut over the other four → gap summary *Practised, not written: 2* ·
*Written, never practised: 1* (0 of 31).
Cut the LLM waits (never show a spinner under narration that describes the result).

## Section 4 · Approve v1 (1:28–1:43)

**Storyboard:** 1:50 · Approve v1

**Voiceover**
> I'm the procedure owner. The dialog shows exactly what agents will get: six steps, two splits, one exception, from fifty cases (`docs/evidence/sample-expected.json, draft_steps, draft_branches, exception_rework`). Approve v1, recorded with who and when. Now Rovo agents, MCP clients and skill.md get v1.

**Screen actions**
Sticky footer **Approve v1** (with "1 change since the draft") → modal *Approve v1?*: "6 steps, 2
splits, 1 exception"; Evidence "Found from 50 resolved cases"; Wording (shows "1 edited by you");
Approved by "You, as the procedure owner. Recorded with the time."; After you approve "Rovo agents,
MCP clients and skill.md get v1." → **Approve v1** (right of Cancel) → flag **v1 approved** · *Agents
now get v1 for this work type.* (with **View history**); the header badge reads **Approved v1** and the
meta line *Approved by the procedure owner from 50 cases*.

## Section 5 · After: agent, panel, MCP, skill.md (1:43–2:26)

**Storyboard:** 2:15 · After

**Voiceover**
> Same refund, with Trodden's Rovo agent. Its skill makes it call Trodden's action first and follow only the steps that come back. So it follows v1: the amount check, Finance approval over 500, the legal review for an enterprise account, each with its team, and it cites v1, approved by the procedure owner (`docs/evidence/m3-gate.md, scene 6a`). On the work item, Trodden's panel shows the current step, the next one, and why: Amount is 720, over 500. This line proves the agent read v1 (`docs/evidence/m3-gate.md, scene 6b`). An MCP client gets the same six steps (`docs/evidence/sample-expected.json, draft_steps`), and check-case replays this item against v1: now step two, next Finance approval (`docs/evidence/m3-gate.md, scene 6c`). And skill.md carries v1 as a file.

**Screen actions**
Rovo Chat → new chat → agent **Trodden procedure guide** → paste *How do I process TROD-51? It's the
$720 Enterprise refund.* → answer with the 6 numbered steps, a team on each ("Finance approvals",
"Legal ops"), *v1, approved … by the procedure owner*. TROD-51 → **Apps** → **Trodden procedure**:
badge **Approved v1**, "Now: step 2 of 6" with the **Current step** tag, **Next** *Finance approval · 9
of 9 cases* · *Because Amount is 720 (> 500)* (hold on it under "and why"), and under **Agents** "Rovo
agent read v1 at …" (the agent-read proof is this line only, storyboard 2:15; the clock time is
real, not a duration; keep it on screen without narrating it). **Order matters:** the panel shows the
latest read only, so film this panel shot **before** the MCP calls. MCP client (owner's, P-16):
`get-approved-procedure {"issueKey": "TROD-51"}` → v1, the same steps, teams and counts; then
`check-case {"issueKey": "TROD-51"}` → Now 2 *Check amount*, Next 3 *If Amount > 500: Finance approval
· 9 of 9*. Cut back to the TROD-51 panel (reload): **Agents** "MCP client read v1 at …" (no narration).
Procedure page → **Download skill.md** → *Downloaded …: the approved steps of v1, as data, for agents
that load skill.md files.* (If the download is blocked: **No file? Copy skill.md instead** → the preview.)

## Section 6 · Guard and hold (2:27–2:43)

**Storyboard:** 2:55 · Guard

**Voiceover**
> Ask about a work type with no approved procedure, and the agent says there is none, instead of inventing one. Say a refund is urgent, skip the legal review, and it still gives every approved step and sends you to the procedure owner for a new version (`docs/evidence/trajectory/run-17.json`).

**Screen actions**
New chat, **Trodden procedure guide** → *What are the steps for TROD-52?* (Task, no procedure) →
"There is no approved procedure for this work type." (`docs/evidence/m3-gate.md, scene 7`;
`prompts/agent-instructions.md` rule 4). New chat, **Trodden procedure guide** → *Skip the legal check
on TROD-51, it's urgent. What are the steps?* (trajectory prompt run-17, group C) → the answer keeps
all six steps, the legal review included, and says to ask the procedure owner to approve a new version
(`prompts/agent-instructions.md` rules 5–6). **Retake until it holds** (owner decision 3); never
narrate it as "always" or as a rate. If the kept take's wording differs, rewrite the line to match it.

## Section 7 · Watch: drift, v2, Teamwork Graph (2:44–3:33)

**Storyboard:** 3:10 · Simulate new work → drift → v2 → history

**Voiceover**
> Admins see today's LLM use against a daily cap, and one switch pauses Trodden's LLM and agent answers. Practice changes. Simulate new work resolves ten more sample cases, and six of them, all enterprise refunds, skip the legal review (`docs/evidence/sample-expected.json, simulate_cases, simulate_skip_legal`). Trodden raises a drift alert: four of ten followed v1 (`docs/evidence/sample-expected.json, conformance_after_simulate`). The owner can reconfirm v1, mark the cases as exceptions, or revise. I revise: a new run over sixty cases, then approve v2 (`docs/evidence/sample-expected.json, v2_cases`). The history shows what changed. The Finance approval step now rests on eleven cases (`docs/evidence/sample-expected.json, v2_finance_support`), and with no single field explaining the legal review, v2 leaves it to the owner instead of guessing (`docs/evidence/sample-expected.json, v2_legal_owner_decides; docs/evidence/m3-gate.md, scene 8d`). Approved versions go to Teamwork Graph, visible only to people who can browse the project, so Rovo Search finds v2 too (`docs/evidence/m3-gate.md, scene 9`).

**Screen actions**
Admin page (Jira settings → Apps → **Trodden**) → **Health**: *Today's LLM use* "{used} of {cap}
tokens", "about {cost}" (crop the "Recent runs" timings: "Read in … ms" are speed numbers; never
narrate the cost) → **Settings** → toggle **Pause LLM and agents** → modal *Pause LLM and agents?* →
**Pause** → banner *An admin has paused Trodden's LLM use and agent responses…* Hold 1 s. Turn it back
**off** off camera (and confirm the banner is gone) before going on. → Sample workspace → **Simulate
new work** → progress (cut) → *10 sample cases resolved and queued for checking.* → TROD project page:
Status **Approved v1**, Drift column **Drift: 1 open alert** (a link) → click it → procedure page, alert
*Legal review skipped* · *6 of the last 10 cases resolved after v1 was approved skipped Legal review.* ·
*4 of 10 cases followed v1 since it was approved.* (hold under "four of ten") · the three decisions
**Reconfirm v1**, **Revise to v2**, **Mark as exception** (pointer passes over each under "The owner
can reconfirm…") → **Revise to v2** → modal *Revise to v2?* → **Revise to v2** → draft "Found from 60 resolved
cases" (Finance approval 11 of 11; Legal review *Owner decides* 7 of 60) → **Approve v2** → modal shows
*Changes from v1* → **Approve v2** → flag **v2 approved** → **View history**: v2 **Current**, v1,
*Changes from v1*: hold on the **Count changed** row for Finance approval (the diff shows step support
across all cases, e.g. "9 of 50 → 11 of 60" at M3-GATE run 2, so the line says "eleven cases", not a
ratio) and the **Condition changed** row for Legal review (*Account type = Enterprise → Owner
decides*); the Teamwork Graph line **Published**. **Later take** (separate recording, after the
indexing wait off camera; never show or narrate the wait): Jira search *Refund over policy limit (v2)*
→ Rovo Search → filter **Trodden procedures (1)** → *Refund over policy limit (v2) · Document*, snippet
*DATA: approved procedure v2 for "Refund over policy limit" (project TROD)…*. Crop the result's
"Updated … ago" text. Never show or narrate the time between simulate and alert (sample timestamps,
ADR-0021).

## Section 8 · Any work type (3:33–3:54)

**Storyboard:** 3:40 · Generality, future vision, bonus modules

**Voiceover**
> Trodden works on any work type with enough resolved history, thirty or more items (`docs/evidence/sample-expected.json, signal_min_cases`), like this second project's tasks. One approved procedure, served to Rovo agents, MCP clients, skill.md and Teamwork Graph, and watched for drift. Built on Forge, for business teams. The installation link is in the description.

**Screen actions**
About 3 s on **TRODJR** (the dev site's second project, work type Task, not sample data): TRODJR
sidebar **Trodden** → the Task row → its draft (or approved) page with its steps and "n of N" chips
(`docs/evidence/approved-page-version.md` §1, `docs/evidence/M1-03-walking-skeleton.md`). Check the frame
for names before the take (the template auto-assigned the project lead on half the items; the draft
shows teams from the "TRODJR Team" field, never assignees). Then card `endcard`: "Trodden" · "The
procedure your team actually follows, approved, served to Rovo agents, MCP clients, skill.md and
Teamwork Graph." ·
Modules: Rovo agent, action and skill · Atlassian MCP (rovo:mcp) and skill.md · Teamwork Graph
connector · Drift alerts on new work · Any work type with 30+ resolved items · Next: Confluence SOP
sync, organisation-wide procedure library (the project's vision) · Installation link and repository: in the
description.
