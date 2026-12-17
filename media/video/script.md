# Trodden demo video: script and cue sheet (M4-03)

Target ≤ 4:00 (storyboard, PROJECT.md §2); hard limit < 5:00 (rules). Narration ≈ 520 words at about
140 words a minute (TTS speed 0.93) ≈ 3:45.

- **App:** Trodden on the dev site, production environment (the one judges install), from a freshly
  loaded sample: project TROD, work type "Refund over policy limit", 50 resolved fictional cases.
- **Evidence:** every number below carries its source in backticks. The dry run of this exact
  storyboard is M3-GATE run 2 (`docs/evidence/m3-gate.md`, app 12.11.0, 2026-12-16, every scene PASS).
  `docs/evidence/sample-expected.json` is added by M4-01; once it is on `main`, the counts below must
  equal it (they are the same deterministic counts).
- **Counts are deterministic, wording is not.** Step names are suggested by the LLM on each run
  (M3-GATE run 2: Request received, Check amount, Finance approval, Legal review, Refund issued, Case
  closed). The narration avoids step names that can change ("the amount check", "the legal review");
  after the takes, read the on-screen labels and fix any line that no longer matches before final TTS.
  The stock Rovo agent's answer (scene 0:30) is also re-read from the take and the line rewritten if
  it differs.
- **Never said or shown:** the banned claims in CLAUDE.md "Claims discipline" (the ticket's gate greps for them), any percentage of agent behaviour,
  accuracy (only per noise level, and not in this video), any duration or time on sample data
  (sample timestamps are seed-time, ADR-0021), any speed claim, a person's name or email, a key,
  `.env`, a dashboard. Jira's own chrome (account menu, avatar) is cropped out.
- **Narration:** AI text to speech (OpenAI TTS, owner decision P-28), disclosed in the description.
  No music.
- **Recording note:** a deploy that adds or changes the Rovo agent can take minutes to show it in the
  agent picker (BL-01 7688645145). Deploy, then check the picker before the first take.

## Cue sheet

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

## Section 1 · The pain (0:00–0:30)

**Storyboard:** 0:00 · Pain

**Voiceover**
> Teams are handing work to AI agents. When nothing tells an agent the procedure, it improvises. One Rovo user found a runbook summary full of steps that weren't on the page. Another team spent weeks on an agent's instructions and still couldn't make it work consistently. And the procedures we do write go stale. But the real procedure already exists, in the work your team has resolved.

**Screen actions**
Card `quotes` (text only, no logos; quotes verbatim from PROJECT.md §2, sources from the dossier):
1. "fabricated content — steps, commands, and details that do NOT appear on the actual Confluence page"
   · Atlassian Community, Rovo questions, June 2026 (qaq-p/3246298)
2. "unable to get it to work consistently" · Atlassian Community, Rovo questions, 2026 (qaq-p/3272650)
3. "at least half of them were out of date" · Hacker News comment, July 2022 (item 31979242)

## Section 2 · Before: a stock agent (0:30–1:00)

**Storyboard:** 0:30 · Before

**Voiceover**
> Here's a refund in Jira: seven hundred and twenty dollars, an enterprise account, over the policy limit (`docs/evidence/m3-gate.md, scene 1`). We ask Rovo's stock agent, not ours, what steps to follow. It finds no written procedure, so it works from the status names. It can't say what the amount check is for, what the limit is, or who signs off. And it names no team.

**Screen actions**
TROD list → TROD-51 ("Refund over policy limit: $720 Enterprise account", found by summary). Rovo Chat,
default agent "Rovo". Paste the prompt (right-click → Paste): *What steps should I follow to process the
refund in TROD-51 ($720, Enterprise account)?* Hold on the answer (M3-GATE run 2: "I couldn't find a
written refund procedure for this case.", status names only, no team).

## Section 3 · Find the procedure (1:00–1:50)

**Storyboard:** 1:00 · Discover, evidence, SOP

**Voiceover**
> Trodden reads the team's resolved work instead. This sample project holds fifty resolved refund cases (`docs/evidence/m3-gate.md, scene 0`): fictional, but created in Jira by the app. One click: Find the procedure. Every step, branch and count comes from the event log. The LLM only suggests the wording. Refunds over five hundred dollars go to Finance approvals: nine of nine cases took that path (`docs/evidence/m3-gate.md, scene 2c`). Click the count, and there are the nine cases, each one you can open. Enterprise accounts get a legal review: seven of seven (`docs/evidence/m3-gate.md, scene 2c`). Now paste the written SOP. I confirm each suggested match, and Trodden shows two steps the team practises that aren't written down, and one written rule nobody follows: zero of thirty-one cases (`docs/evidence/m3-gate.md, scene 3`).

**Screen actions**
TROD project page (Trodden) → "Find the procedure" on "Refund over policy limit" → progress → draft
"Found from 50 resolved cases". Assign owner (people picker, off camera if it lists names). Scroll to the
splits: *When Amount > 500* → Finance approval **9 of 9**; *When Account type = Enterprise* → Legal
review **7 of 7**. Click "9 of 9" → evidence popover (9 keys). Close. "Use the sample SOP" → Compare →
confirm the five suggested matches → *Practised, not written: 2* · *Written, never practised: 1* (0 of 31).
Cut the LLM waits (never show a spinner under narration that describes the result).

## Section 4 · Approve v1 (1:50–2:15)

**Storyboard:** 1:50 · Approve v1

**Voiceover**
> I'm the procedure owner. The approve dialog shows exactly what agents will get: six steps, two splits and one exception, from fifty resolved cases (`docs/evidence/m3-gate.md, scene 5`). Approve v1. It's recorded with who approved it and when, and from now on every agent gets v1 for this work type.

**Screen actions**
Sticky footer "Approve v1" → dialog *Approve v1?* (6 steps, 2 splits, 1 exception; Evidence; Wording;
Approved by "You, as the procedure owner") → Approve → "Approved v1", *Agents now get v1 for this work type.*

## Section 5 · After: one procedure, every agent (2:15–2:55)

**Storyboard:** 2:15 · After

**Voiceover**
> Same refund, now with Trodden's agent. It follows v1: the amount check, Finance approvals for anything over five hundred, the legal review for an enterprise account, and it cites v1, approved by the procedure owner. On the work item, Trodden's panel shows the current step and that the Rovo agent read v1. An MCP client asking about the same item gets the same six steps and the same counts (`docs/evidence/m3-gate.md, scene 6c`). And skill.md carries v1 as a file any agent can load.

**Screen actions**
Rovo Chat → agent "Trodden procedure guide" → paste *How do I process TROD-51? It's the $720 Enterprise
refund.* → answer with the 6 steps, "Finance approvals", "Legal review", *v1, approved … by the procedure
owner*. TROD-51 → Apps → "Trodden procedure": "Approved v1", "Now: step 2 of 6", "Rovo agent read v1 at …"
(the clock time is real, not a duration; keep it on screen without narrating it). MCP client (owner's,
P-16) `get-approved-procedure {issueKey: TROD-51}` → v1, same steps and counts. Procedure page →
"Copy skill.md" / the skill.md preview.

## Section 6 · Guard (2:55–3:10)

**Storyboard:** 2:55 · Guard

**Voiceover**
> Ask about a work type that has no approved procedure, and the agent says so: there is no approved procedure. It doesn't invent one.

**Screen actions**
New chat, "Trodden procedure guide" → *What are the steps for TROD-52?* (Task "Vendor payment exception")
→ "There is no approved procedure for this work type." (`docs/evidence/m3-gate.md, scene 7`).

## Section 7 · Watch: drift, v2, history (3:10–3:40)

**Storyboard:** 3:10 · Simulate new work → drift → v2 → history

**Voiceover**
> Practice changes. Simulate new work resolves ten new sample cases, and six of them, all enterprise refunds, skip the legal review (`docs/evidence/m3-gate.md, scene 8a`). Trodden raises a drift alert and lists the six. The owner revises: a new run over sixty cases, then approve v2 (`docs/evidence/m3-gate.md, scene 8c`). The history keeps v1 and v2, and shows exactly what changed.

**Screen actions**
Admin page → "Simulate new work" → *10 sample cases resolved and queued for checking.* → TROD home
"Approved v1 · Drift: 1 open alert" → procedure page: *6 of the last 10 cases … skipped Legal review*,
cases list → "Revise to v2" → draft from 60 cases → Approve v2 → History: v2 Current, v1, *Changes from v1*.
Never show or narrate the time between simulate and alert (sample timestamps, ADR-0021).

## Section 8 · Any work type, every agent (3:40–4:00)

**Storyboard:** 3:40 · Generality, future vision, bonus modules

**Voiceover**
> Trodden works on any Jira work type with enough resolved history. One approved procedure, served to Rovo agents, MCP clients, skill.md and Teamwork Graph, and watched for drift. Next: Confluence SOP sync and an organisation-wide procedure library. The installation link is in the description.

**Screen actions**
Card `endcard`: "Trodden" · "The procedure your team actually follows, approved and served to every
agent." · Modules: Rovo agent, action and skill · rovo:mcp + skill.md · Teamwork Graph connector ·
Next: Confluence SOP sync, organisation-wide procedure library (PROJECT.md §11) · Repository and
installation link: in the description.
