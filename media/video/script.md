# Trodden demo video: script and cue sheet (M4-03)

Target ≤ 4:00 (storyboard, PROJECT.md §2); hard limit < 5:00 (rules). The measured timings are in
the cue sheet below (from the generated voice-over).

- **App:** Trodden on the dev site, installed from the **production** environment at the judged
  version (v1.0, M4-06), from a freshly loaded sample: project TROD, work type "Refund over policy
  limit", 50 resolved fictional cases, two open items (TROD-51 refund, TROD-52 Task).
- **Evidence:** every number below carries its source in backticks. Counts cite
  `docs/evidence/sample-expected.json` by key (the same table as JUDGES.md, "Expected numbers on the
  sample", kept equal by `test/docs`). What the stock agent said cites `docs/evidence/m3-gate.md`
  (M3-GATE run 2, the dry run of this storyboard, every scene PASS).
- **Counts are deterministic, wording is not.** Step names are suggested by the LLM on each run
  (JUDGES.md: Request received, Check amount, Finance approval, Legal review, Refund issued, Case
  closed). The narration avoids step names that can change ("the amount check", "the legal review");
  after the takes, read the on-screen labels and fix any line that no longer matches before final TTS.
  The stock Rovo agent's answer (scene 0:30) is also re-read from the take and the line rewritten if
  it differs.
- **Never said or shown:** the banned claims in CLAUDE.md "Claims discipline" (the ticket's gate greps
  for them), any percentage of agent behaviour, accuracy (only per noise level, and not in this video),
  any duration or time on sample data (sample timestamps are seed-time, ADR-0021), any speed claim, a
  person's name or email, a key, `.env`, a dashboard. Jira's own chrome (account menu, avatar, the
  people picker's list) is cropped out or kept off camera.
- **Narration:** AI text to speech (OpenAI `tts-1-hd`, voice `onyx`, speed 0.93; owner decision P-28),
  disclosed in the description. No music.
- **Recording note:** a deploy that adds or changes the Rovo agent can take minutes to show it in the
  agent picker (BL-01 7688645145). Install, then check the picker before the first take.
- **Shot list and starting states:** `media/video/shot-list.md`.

## Storyboard map

| Storyboard | Section | Scene | Rubric criterion |
|---|---|---|---|
| 0:00 | 1 | Pain (card) | Potential Impact |
| 0:30 | 2 | Before: stock Rovo agent | Potential Impact, Innovation |
| 1:00 | 3 | Find the procedure, evidence, SOP | Technological Implementation, Innovation |
| 1:50 | 4 | Approve v1 | Design |
| 2:15 | 5 | After: agent, issue panel, MCP, skill.md | Technological Implementation, bonuses (agents, MCP) |
| 2:55 | 6 | Guard | Technological Implementation |
| 3:10 | 7 | Drift → v2 → history | Innovation, Impact |
| 3:40 | 8 | Generality, vision, bonus modules (card) | Presentation, bonuses (Teamwork Graph) |

## Cue sheet (measured from the generated audio)

| Section | Title | Starts | Runs | Ends |
|---|---|---|---|---|
| 1 | The pain | 0.0 s | 26.0 s | 26.0 s |
| 2 | Before: a stock agent | 26.1 s | 21.7 s | 47.8 s |
| 3 | Find the procedure | 47.9 s | 45.3 s | 93.2 s |
| 4 | Approve v1 | 93.3 s | 18.0 s | 111.3 s |
| 5 | After: one procedure, every agent | 111.4 s | 33.0 s | 144.4 s |
| 6 | Guard | 144.5 s | 8.7 s | 153.3 s |
| 7 | Watch: drift, v2, history | 153.4 s | 21.1 s | 174.5 s |
| 8 | Any work type, every agent | 174.6 s | 19.8 s | 194.5 s |

**Total 194.5 s (3:14).** Voice `onyx`, `tts-1-hd`, speed 0.93, 0.1 s between sections.

---

## Section 1 · The pain (0:00–0:26)

**Storyboard:** 0:00 · Pain

**Voiceover**
> Teams are handing work to AI agents. When nothing tells an agent the procedure, it improvises. One Rovo user found a runbook summary full of steps that weren't on the page. Another team spent weeks on an agent's instructions and still couldn't make it work consistently. And the procedures we do write go stale. But the real procedure already exists, in the work your team has resolved.

**Screen actions**
Card `quotes` (text only, no logos; quotes verbatim from PROJECT.md §2, sources from the dossier):
1. "fabricated content — steps, commands, and details that do NOT appear on the actual Confluence page"
   · Atlassian Community, Rovo questions, June 2026 (qaq-p/3246298)
2. "unable to get it to work consistently" · Atlassian Community, Rovo questions, 2026 (qaq-p/3272650)
3. "at least half of them were out of date" · Hacker News comment, July 2022 (item 31979242)

## Section 2 · Before: a stock agent (0:26–0:47)

**Storyboard:** 0:30 · Before

**Voiceover**
> Here's a refund in Jira: seven hundred and twenty dollars, an enterprise account, over the policy limit. We ask Rovo's stock agent, not ours, what steps to follow. It finds no written procedure, so it works from the status names. It can't say what the amount check is for, what the limit is, or who signs off (`docs/evidence/m3-gate.md, scene 1`). And it names no team.

**Screen actions**
TROD list → TROD-51 ("Refund over policy limit: $720 Enterprise account", found by summary). Rovo Chat,
default agent "Rovo". Paste the prompt (right-click → Paste): *What steps should I follow to process the
refund in TROD-51 ($720, Enterprise account)?* Hold on the answer (M3-GATE run 2: "I couldn't find a
written refund procedure for this case.", status names only, no team).

## Section 3 · Find the procedure (0:47–1:33)

**Storyboard:** 1:00 · Discover, evidence, SOP

**Voiceover**
> Trodden reads the team's resolved work instead. This sample project holds fifty resolved refund cases (`docs/evidence/sample-expected.json, sample_cases_resolved`): fictional, but created in Jira by the app. One click: Find the procedure. Every step, branch and count comes from the event log. The LLM only suggests the wording. Refunds over five hundred dollars go to Finance approvals: nine of nine cases took that path (`docs/evidence/sample-expected.json, branch_finance_support`). Click the count, and there are the nine cases, each one you can open. Enterprise accounts get a legal review: seven of seven (`docs/evidence/sample-expected.json, branch_legal_support`). Now paste the written SOP. I confirm each suggested match, and Trodden shows two steps the team practises that aren't written down, and one written rule nobody follows: zero of thirty-one cases (`docs/evidence/sample-expected.json, sop_practised_not_written, sop_written_never_practised_count`).

**Screen actions**
TROD project page (sidebar **Trodden**) → **Find the procedure** on "Refund over policy limit" → progress
(cut) → draft "Found from 50 resolved cases", **Sample data** badge. **Assign owner** → search people →
pick the account (off camera: the list shows names) → the line reads **Owner assigned**. Scroll to the
splits: *When Amount > 500* → Finance approval **9 of 9**; *When Account type = Enterprise* → Legal
review **7 of 7**. Click **9 of 9** → evidence popover (9 work items). Close. Tab **Compare with SOP** →
**Use the sample SOP** → **Compare** → confirm the suggested matches (5 sentences) → gap summary
*Practised, not written: 2* · *Written, never practised: 1* (0 of 31).
Cut the LLM waits (never show a spinner under narration that describes the result).

## Section 4 · Approve v1 (1:33–1:51)

**Storyboard:** 1:50 · Approve v1

**Voiceover**
> I'm the procedure owner. The approve dialog shows exactly what agents will get: six steps, two splits and one exception, from fifty resolved cases (`docs/evidence/sample-expected.json, draft_steps, draft_branches, exception_rework`). Approve v1. It's recorded with who approved it and when, and from now on every agent gets v1 for this work type.

**Screen actions**
Sticky footer **Approve v1** → modal *Approve v1?*: "6 steps, 2 splits, 1 exception"; Evidence "Found
from 50 resolved cases"; Wording; Approved by "You, as the procedure owner. Recorded with the time."
→ **Approve v1** (right of Cancel) → flag **v1 approved** · *Agents now get v1 for this work type.*
(with **View history**); the header badge reads **Approved v1** and the meta line *Approved by the
procedure owner from 50 cases*.

## Section 5 · After: one procedure, every agent (1:51–2:24)

**Storyboard:** 2:15 · After

**Voiceover**
> Same refund, now with Trodden's agent. It follows v1: the amount check, Finance approvals for anything over five hundred, the legal review for an enterprise account, and it cites v1, approved by the procedure owner. On the work item, Trodden's panel shows the current step, and the line that proves the Rovo agent read v1. An MCP client asking about the same item gets the same six steps and the same counts (`docs/evidence/sample-expected.json, draft_steps`). And skill.md carries v1 as a file, for agents that load skills.

**Screen actions**
Rovo Chat → agent **Trodden procedure guide** → paste *How do I process TROD-51? It's the $720
Enterprise refund.* → answer with the 6 steps, "Finance approvals", "Legal review", *v1, approved … by
the procedure owner*. TROD-51 → **Apps** → **Trodden procedure**: badge **Approved v1**, "Now: step 2
of 6" with the **Current step** tag, and under **Agents** "Rovo agent read v1 at …" (the agent-read
proof is this line only, PROJECT.md §2 2:15; the clock time is real, not a duration; keep it on screen
without narrating it). **Order matters:** the panel shows the latest read only, so film the panel
**before** the MCP call. MCP client (owner's, P-16) `get-approved-procedure {"issueKey": "TROD-51"}` →
v1, the same steps, teams and counts. Procedure page → **Download skill.md** → *Downloaded …: the
approved steps of v1, as data, for agents that load skill.md files.* (If the download is blocked:
**No file? Copy skill.md instead** → the preview.)

## Section 6 · Guard (2:24–2:33)

**Storyboard:** 2:55 · Guard

**Voiceover**
> Ask about a work type that has no approved procedure, and the agent says so: there is no approved procedure. It doesn't invent one.

**Screen actions**
New chat, **Trodden procedure guide** → *What are the steps for TROD-52?* (Task, no procedure) →
"There is no approved procedure for this work type." (`docs/evidence/m3-gate.md, scene 7`;
`prompts/agent-instructions.md` rule 4).

## Section 7 · Watch: drift, v2, history (2:33–2:54)

**Storyboard:** 3:10 · Simulate new work → drift → v2 → history

**Voiceover**
> Practice changes. Simulate new work resolves ten new sample cases, and six of them, all enterprise refunds, skip the legal review (`docs/evidence/sample-expected.json, simulate_cases, simulate_skip_legal`). Trodden raises a drift alert and lists the six. The owner revises: a new run over sixty cases, then approve v2 (`docs/evidence/sample-expected.json, v2_cases`). The history keeps v1 and v2, and shows exactly what changed.

**Screen actions**
Admin page (Jira settings → Apps → Trodden) → Sample workspace → **Simulate new work** → progress (cut)
→ *10 sample cases resolved and queued for checking.* → TROD project page: Status **Approved v1**, Drift
column **Drift: 1 open alert** (a link) → click it → procedure page, alert *Legal review skipped* ·
*6 of the last 10 cases resolved after v1 was approved skipped Legal review.* · *Cases that changed (6)*
· *Cases that followed v1 (4)* → **Revise to v2** → modal *Revise to v2?* → **Revise to v2** → draft
"Found from 60 resolved cases" (Finance approval 11 of 11; Legal review *Owner decides* 7 of 60) →
**Approve v2** → modal shows *Changes from v1* → **Approve v2** → flag **v2 approved** → **View history**:
v2 **Current**, v1, *Changes from v1*, and the Teamwork Graph line (**Published** only if the
connection is made on this install; otherwise crop it). Never show or narrate the time between
simulate and alert (sample timestamps, ADR-0021).

## Section 8 · Any work type, every agent (2:54–3:14)

**Storyboard:** 3:40 · Generality, future vision, bonus modules

**Voiceover**
> Trodden works on any Jira work type with enough resolved history. One approved procedure, served to Rovo agents, MCP clients, skill.md and Teamwork Graph, and watched for drift. Next: Confluence SOP sync and an organisation-wide procedure library. The installation link is in the description.

**Screen actions**
Card `endcard`: "Trodden" · "The procedure your team actually follows, approved and served to every
agent." · Modules: Rovo agent, action and skill · rovo:mcp + skill.md · Teamwork Graph connector ·
Next: Confluence SOP sync, organisation-wide procedure library (PROJECT.md §11) · Repository and
installation link: in the description.
