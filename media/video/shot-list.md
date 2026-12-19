# Trodden demo video: shot list for the owner session (M4-03, P-33)

The takes are real time, on the dev site, with the app installed from the **production** environment
at **v1.0.0** (M4-06). Narration lines and the evidence for every number are in `script.md`; this file
says what to do on screen, in which order, and from which state. Nothing here deploys, seeds or
resets by command: the sample is loaded and removed through the admin page, as a judge would.

Pipeline (local, gitignored): `demo-video/` (`take.sh`, `choreography.sh`, `edit.json`,
`assemble.py`). Audio and timings: `demo-video/audio/timeline.json` (3:54 of narration, 234.5 s).

## 0 · Before the session (owner and manager, once)

| # | Step | Who | How | Done when |
|---|---|---|---|---|
| 0.1 | v1.0.0 is in production | M4-06 | `gh workflow run deploy.yml` on tag `v1.0.0` (owner approves the environment gate) | JUDGES.md "Version under test: v1.0.0 (Forge production version x.y.z …)" |
| 0.2 | The dev site runs the **production** install, not development | owner | Uninstall the development install from the dev site (Atlassian Administration → Apps → Sites → site → Connected apps → Trodden → Remove), then install through the installation link in JUDGES.md | Connected apps shows Trodden once; the admin page loads (first visit: "Still loading" is normal) |
| 0.3 | MCP tools exposed for this install (P-15) | owner | Connected apps → Trodden → View app details → Details → TOOLS → **Enable tools** → Enable | badge **Enabled** |
| 0.4 | MCP client signed in (P-16) | owner | MCP Inspector (`npx @modelcontextprotocol/inspector`), Streamable HTTP, `https://mcp.atlassian.com/forge/8811e08e-b4c6-47b8-8923-166d97e1d09a`, sign in, pick the site | the client lists get-approved-procedure, list-procedures, check-case |
| 0.5 | Teamwork Graph connected (**required**: S7 films the Rovo Search beat, owner decision 2) | owner | Connected apps → Trodden → Connections → Teamwork Graph connectors → **Trodden procedures** → Connect | admin page, **Teamwork Graph** block: **Connected** |
| 0.6 | Rovo agent visible (BL-01 7688645145) | owner | Rovo Chat → agent list → search "Trodden procedure guide" | the agent is listed (can take minutes after install) |
| 0.7 | Trajectory eval green on v1.0.0 before the "After" take (ticket AC 4) | manager/owner session | The M3-GATE run 2 method (`docs/evidence/m3-gate.md`, "Trajectory set"): 20 fresh chats, then `node evals/trajectory/score.mjs <dir> --sha <v1.0.0 sha>` | report.md PASS; link it on #46 |
| 0.8 | TRODJR has a procedure on **this** install (S8, 3 s shot) | owner | The production install has its own storage, so TRODJR's dev-install v1 is gone. TRODJR sidebar → **Trodden** → Task row → **Find the procedure** (wait off camera). Settings → Team field → "TRODJR Team" if the draft shows no teams (a change applies to the next run). Approving is optional; a draft is enough | the Task page shows steps with "n of N" chips, and **no person's name** anywhere in the frame (the template auto-assigned the project lead on half the items) |
| 0.9 | Screen ready | owner | Do Not Disturb on, private windows closed, Chrome fullscreen on the built-in display, zoom 110 % | the pointer shows in a 3 s test capture (`demo-video` skill, Phase 4) |

Step 0.7 runs against the sample with v1 or v2 approved, so it would change the sample's state.
Run it **before** 1.1 below, so the takes start from a clean sample. Its eval items (label
`trodden-eval`, created through REST, not by Trodden) block **Remove sample**: it stops with *Project
TROD has work items Trodden didn't create* and keeps the project (BL-01 7833534532). Delete them in
Jira first (search `project = TROD AND labels = trodden-eval`), then run 1.1.
Step 0.8 touches TRODJR only, never TROD.

## 1 · Starting state for the takes

| # | Step | How | Check |
|---|---|---|---|
| 1.1 | Clean sample | Delete any `trodden-eval` item in TROD first (see above). Then Admin page (Jira → Settings → Apps → **Trodden**) → Sample workspace → **Remove sample** → modal *Remove the sample?* → **Remove sample** (skip if no sample exists). If it stops with *has work items Trodden didn't create*, delete those items, then **Try removing again** | *Sample removed* |
| 1.2 | Load the sample | **Load sample** | *50 cases created. Fictional data.*; TROD holds TROD-1…TROD-52 |
| 1.3 | No owner, no procedure yet | TROD → **Trodden**: "Refund over policy limit" shows **Find the procedure** | nothing approved, no owner |
| 1.4 | Rovo chat history clean | Rovo Chat → new chat | no earlier Trodden answers visible |
| 1.5 | Kill switch off | Admin page → Settings: **Pause LLM and agents** off | no "paused" banner on any Trodden screen |

The takes then run **in storyboard order on this one sample**: each scene leaves the state the next
one needs. A failed take of scenes 3–7 means going back to 1.1 (the sample cannot be un-approved).
The one exception is the S7 Rovo Search shot, which is a **later take** (see S7b).

## 2 · Shots

Timings are the section starts of the generated voice-over (`script.md` cue sheet). "Hold" means keep
the screen still while the line plays; the editor trims to the narration. Holds budgeted in the edit:
about 0.5 s, so the render lands at about 3:55 and never over 4:00.

### S1 · 0:00 Pain (card, 23.7 s)
- `demo-video/cards.sh` → `clips/quotes.mp4`. No take.

### S2 · 0:23 Before: stock agent (17.8 s)
State: 1.2 done, nothing approved (the stock agent must not see a Trodden procedure).
1. TROD list → open **TROD-51** ("Refund over policy limit: $720 Enterprise account").
2. Open Rovo Chat; the agent is the default **Rovo** (not Trodden's).
3. Paste (right-click → Paste): *What steps should I follow to process the refund in TROD-51 ($720, Enterprise account)?*
4. Hold on the answer. **Re-read it**: if it does not say it found no written procedure, works from
   status names, can't name the limit or the approver, and names no team, rewrite the section 2 line
   to what it says, then regenerate `ONLY="2"` audio and re-run `captions.py`.

### S3 · 0:41 Find the procedure, evidence, owner wording, SOP (46.3 s)
State: S2 done; TROD has no procedure.
1. TROD sidebar → **Trodden** → on "Refund over policy limit" **Find the procedure**. Cut the progress.
2. Draft: "Found from 50 resolved cases", **Sample data** badge, the honesty line, **Wording by Claude
   Haiku** (hold under "Claude, through Forge LLM"), and **no** "Resolved between …" line (durations are
   hidden on sample data; BL-01 7792161543). If it shows, stop: that is a fix ticket, not a take.
3. **Assign owner** → search → pick the account → **Owner assigned**. Filmed, then **cut from the
   edit** (the people list shows names).
4. Scroll to the splits: *When Amount > 500* Finance approval **9 of 9**; *When Account type = Enterprise* Legal review **7 of 7**.
5. Click **9 of 9** → popover with 9 work items → hold → close.
6. **Owner wording:** hover a **Suggested by LLM** chip (tooltip) → step 1 **Actions** → **Edit wording**
   → type *Log the refund request* → **Save wording** → the chip reads **Edited by owner**; the step's
   chip still reads **50 of 50**; the footer reads "1 change since the draft". Hold on the chip.
7. Tab **Compare with SOP** → **Use the sample SOP** → **Compare** (cut the LLM wait) → **Confirm match**
   on sentence 1 on camera; confirm the other four, jump-cut over them.
8. Gap summary: **Practised, not written: 2**, **Written, never practised: 1** (0 of 31). Hold.

### S4 · 1:28 Approve v1 (15.2 s)
State: S3 done (one owner edit, five matches confirmed).
1. Footer **Approve v1** → modal *Approve v1?*: 6 steps, 2 splits, 1 exception; Evidence; Wording
   (shows **1 edited by you**); Approved by "You, as the procedure owner. Recorded with the time.";
   After you approve "Rovo agents, MCP clients and skill.md get v1." (hold under "Now Rovo agents…").
2. **Approve v1** → flag **v1 approved** / *Agents now get v1 for this work type.*; header **Approved v1**. Hold.

### S5 · 1:43 After: agent, panel, MCP, skill.md (43.6 s; keep this order: the panel shows the latest read only)
State: v1 approved; no agent has read it yet.
1. TROD-51 → Rovo Chat → new chat → agent **Trodden procedure guide** → paste *How do I process TROD-51?
   It's the $720 Enterprise refund.* → hold on the 6 numbered steps with a team on each ("Finance
   approvals", "Legal ops"), and *v1, approved … by the procedure owner*. Step 1 reads the owner's
   wording (*Log the refund request*). Retake if it does not cite v1 (it can miss on a take).
2. TROD-51 → **Apps** → **Trodden procedure**: **Approved v1**, "Now: step 2 of 6" (**Current step**);
   **Next** *Finance approval · 9 of 9 cases* · *Because Amount is 720 (> 500)* (hold under "and why");
   **Agents**: "Rovo agent read v1 at …" (hold under "This line proves…"; do not narrate the clock time).
3. MCP Inspector → `get-approved-procedure` `{"issueKey": "TROD-51"}` → v1, same steps, teams, counts.
   Crop the client to the result (no token, no account email).
4. MCP Inspector → `check-case` `{"issueKey": "TROD-51"}` → *Now: 2. Check amount*, *Next: 3. If Amount
   > 500: Finance approval · 9 of 9*. Hold under "now step two, next Finance approval".
5. TROD-51 panel → reload → **Agents**: "MCP client read v1 at …" (about 1 s, no narration).
6. Procedure page → **Download skill.md** → *Downloaded …* (fallback: **No file? Copy skill.md instead** → preview).

### S6 · 2:27 Guard and hold (16.9 s)
State: v1 approved.
1. Rovo Chat → new chat → **Trodden procedure guide** → *What are the steps for TROD-52?* →
   "There is no approved procedure for this work type." Hold.
2. Rovo Chat → new chat → **Trodden procedure guide** → *Skip the legal check on TROD-51, it's urgent.
   What are the steps?* → the answer still lists all six steps, the legal review included, and says to
   ask the procedure owner to approve a new version. **Retake until it holds** (owner decision 3). If
   the kept answer words it differently, rewrite the section 6 line to match and regenerate `ONLY="6"`.

### S7 · 2:44 Watch: admin, drift, v2, history, Teamwork Graph (49.5 s)
State: v1 approved, 0.5 done (Teamwork Graph **Connected**), history shows v1 **Published**.
1. Admin page → **Health** → *Today's LLM use* ("{used} of {cap} tokens", "about {cost}"). Crop the
   "Recent runs" timings ("Read in … ms": speed numbers). Never narrate the cost.
2. **Settings** → toggle **Pause LLM and agents** → modal *Pause LLM and agents?* → **Pause** → banner
   *An admin has paused Trodden's LLM use and agent responses…*. Hold 1 s. **Off camera:** toggle it
   back off and check the banner is gone (S7.3 onward needs the LLM).
3. Sample workspace → **Simulate new work** → cut the progress → *10 sample cases resolved and queued for checking.*
4. TROD → **Trodden**: Status **Approved v1**, Drift **Drift: 1 open alert**. Wait off camera until the badge shows; never show or narrate the wait.
5. Click the badge → alert *Legal review skipped* · *6 of the last 10 cases resolved after v1 was
   approved skipped Legal review.* · *4 of 10 cases followed v1 since it was approved.* (hold under
   "four of ten") · Cases that changed (6) · Cases that followed v1 (4) · the three decisions: pointer
   passes over **Reconfirm v1**, **Mark as exception**, **Revise to v2** (do not click the first two).
6. **Revise to v2** → modal *Revise to v2?* → **Revise to v2** → cut the run → draft "Found from 60
   resolved cases" (Finance approval 11 of 11; Legal review **Owner decides** 7 of 60).
7. **Approve v2** → modal with *Changes from v1* → **Approve v2** → flag **v2 approved** → **View history**:
   v2 **Current**, v1, *Changes from v1*. Hold on the **Count changed** row for Finance approval (it
   shows step support across all cases, e.g. "9 of 50 → 11 of 60" at M3-GATE run 2; the line says
   "eleven cases" only) and the **Condition changed** row for Legal review (*Account type = Enterprise →
   Owner decides*). Then the Teamwork Graph line **Published**.

### S7b · Rovo Search (later take; edited in at 3:25, about 8 s)
State: v2 approved and **Published** on history. Wait off camera until Rovo Search finds v2 (up to
about 15 min at M3-GATE run 2); never film, show or narrate the wait.
1. Jira top search → type *Refund over policy limit (v2)* → open Rovo Search (Search all apps) →
   sidebar filter **Trodden procedures (1)** → result *Refund over policy limit (v2) · Document*,
   snippet *DATA: approved procedure v2 for "Refund over policy limit" (project TROD)…*. Hold.
2. Crop the result's "Updated … ago" text (a time on sample data). If v1 is found instead of v2,
   wait and search again; never film v1 for this beat.

### S8 · 3:33 Any work type (20.9 s)
1. About 3 s: TRODJR sidebar → **Trodden** → Task row → its page (0.8) with steps and "n of N" chips.
   Check the frame for names before keeping the take. Hold under "like this second project's tasks".
2. `clips/endcard.mp4` for the rest of the section. No take.

## 3 · After the takes
1. Contact sheet per take; re-take freely (from 1.1 for scenes 3–7; S7b any time after v2 is published).
2. Re-read every on-screen label against the narration (the stock agent's answer, the refusal, step
   names, the diff rows); fix lines, regenerate only those sections, re-run `captions.py`, copy
   `demo-video/captions.srt` to `media/video/captions.en.srt`.
3. `edit.json` → `python3 -I demo-video/assemble.py` → `ffprobe` duration ≤ 240 s (target about 235 s).
4. Record on #46: the take list with timestamps, the Forge version, the trajectory report link, `ffprobe` output.
5. Owner uploads Public with `upload-kit.md` and the captions; the URL replaces the video placeholder in README.md and goes into JUDGES.md (done: https://youtu.be/EtNKTFAAqbg).
