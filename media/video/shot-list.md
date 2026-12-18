# Trodden demo video: shot list for the owner session (M4-03, P-33)

The takes are real time, on the dev site, with the app installed from the **production** environment
at **v1.0.0** (M4-06). Narration lines and the evidence for every number are in `script.md`; this file
says what to do on screen, in which order, and from which state. Nothing here deploys, seeds or
resets by command: the sample is loaded and removed through the admin page, as a judge would.

Pipeline (local, gitignored): `demo-video/` (`take.sh`, `choreography.sh`, `edit.json`,
`assemble.py`). Audio and timings: `demo-video/audio/timeline.json`.

## 0 · Before the session (owner and manager, once)

| # | Step | Who | How | Done when |
|---|---|---|---|---|
| 0.1 | v1.0.0 is in production | M4-06 | `gh workflow run deploy.yml` on tag `v1.0.0` (owner approves the environment gate) | JUDGES.md "Version under test: v1.0.0 (Forge production version x.y.z …)" |
| 0.2 | The dev site runs the **production** install, not development | owner | Uninstall the development install from the dev site (Atlassian Administration → Apps → Sites → site → Connected apps → Trodden → Remove), then install through the installation link in JUDGES.md | Connected apps shows Trodden once; the admin page loads (first visit: "Still loading" is normal) |
| 0.3 | MCP tools exposed for this install (P-15) | owner | Connected apps → Trodden → View app details → Details → TOOLS → **Enable tools** → Enable | badge **Enabled** |
| 0.4 | MCP client signed in (P-16) | owner | MCP Inspector (`npx @modelcontextprotocol/inspector`), Streamable HTTP, `https://mcp.atlassian.com/forge/8811e08e-b4c6-47b8-8923-166d97e1d09a`, sign in, pick the site | the client lists get-approved-procedure, list-procedures, check-case |
| 0.5 | Teamwork Graph connected (needed for the 3:40 "served to … Teamwork Graph" line and the history's **Published**) | owner | Connected apps → Trodden → Connections → Teamwork Graph connectors → **Trodden procedures** → Connect | admin page, **Teamwork Graph** block: **Connected** |
| 0.6 | Rovo agent visible (BL-01 7688645145) | owner | Rovo Chat → agent list → search "Trodden procedure guide" | the agent is listed (can take minutes after install) |
| 0.7 | Trajectory eval green on v1.0.0 before the "After" take (ticket AC 4) | manager/owner session | The M3-GATE run 2 method (`docs/evidence/m3-gate.md`, "Trajectory set"): 20 fresh chats, then `node evals/trajectory/score.mjs <dir> --sha <v1.0.0 sha>` | report.md PASS; link it on #46 |
| 0.8 | Screen ready | owner | Do Not Disturb on, private windows closed, Chrome fullscreen on the built-in display, zoom 110 % | the pointer shows in a 3 s test capture (`demo-video` skill, Phase 4) |

Step 0.7 runs against the sample with v1 or v2 approved, so it would change the sample's state.
Run it **before** 1.1 below, so 1.1 removes everything it created (its eval items included) and the
takes start from a clean sample.

## 1 · Starting state for the takes

| # | Step | How | Check |
|---|---|---|---|
| 1.1 | Clean sample | Admin page (Jira → Settings → Apps → **Trodden**) → Sample workspace → **Remove sample** → modal *Remove the sample?* → **Remove sample** (skip if no sample exists) | *Sample removed* |
| 1.2 | Load the sample | **Load sample** | *50 cases created. Fictional data.*; TROD holds TROD-1…TROD-52 |
| 1.3 | No owner, no procedure yet | TROD → **Trodden**: "Refund over policy limit" shows **Find the procedure** | nothing approved, no owner |
| 1.4 | Rovo chat history clean | Rovo Chat → new chat | no earlier Trodden answers visible |

The takes then run **in storyboard order on this one sample**: each scene leaves the state the next
one needs. A failed take of scenes 3–7 means going back to 1.1 (the sample cannot be un-approved).

## 2 · Shots

Timings are from the generated voice-over (`script.md` cue sheet). "Hold" means keep the screen
still while the line plays; the editor trims to the narration.

### S1 · 0:00 Pain (card)
- `demo-video/cards.sh` → `clips/quotes.mp4`. No take.

### S2 · 0:30 Before (stock agent)
State: 1.2 done, nothing approved (the stock agent must not see a Trodden procedure).
1. TROD list → open **TROD-51** ("Refund over policy limit: $720 Enterprise account").
2. Open Rovo Chat; the agent is the default **Rovo** (not Trodden's).
3. Paste (right-click → Paste): *What steps should I follow to process the refund in TROD-51 ($720, Enterprise account)?*
4. Hold on the answer. **Re-read it**: if it does not say it found no written procedure, works from
   status names and names no team, rewrite the section 2 line to what it says, then regenerate
   `ONLY="2"` audio and re-run `captions.py`.

### S3 · 1:00 Find the procedure, evidence, SOP
1. TROD sidebar → **Trodden** → on "Refund over policy limit" **Find the procedure**. Cut the progress.
2. Draft: "Found from 50 resolved cases", **Sample data** badge, and **no** "Resolved between …" line
   (durations are hidden on sample data; BL-01 7792161543 saw it in the UI preview only). If it shows,
   stop: that is a fix ticket, not a take.
3. **Assign owner** → search → pick the account **off camera** (the list shows names) → **Owner assigned**.
4. Scroll to the splits: *When Amount > 500* Finance approval **9 of 9**; *When Account type = Enterprise* Legal review **7 of 7**.
5. Click **9 of 9** → popover with 9 work items → hold → close.
6. Tab **Compare with SOP** → **Use the sample SOP** → **Compare** (cut the LLM wait) → confirm each suggested match.
7. Gap summary: **Practised, not written: 2**, **Written, never practised: 1** (0 of 31). Hold.

### S4 · 1:50 Approve v1
1. Footer **Approve v1** → modal *Approve v1?*: 6 steps, 2 splits, 1 exception; Evidence; Wording; Approved by "You, as the procedure owner. Recorded with the time."
2. **Approve v1** → flag **v1 approved** / *Agents now get v1 for this work type.*; header **Approved v1**. Hold.

### S5 · 2:15 After (keep this order: the panel shows the latest read only)
1. TROD-51 → Rovo Chat → new chat → agent **Trodden procedure guide** → paste *How do I process TROD-51? It's the $720 Enterprise refund.* → hold on the 6 steps, "Finance approvals", "Legal review", *v1, approved … by the procedure owner*.
2. TROD-51 → **Apps** → **Trodden procedure**: **Approved v1**, "Now: step 2 of 6" (**Current step**), **Agents**: "Rovo agent read v1 at …". Hold (do not narrate the clock time).
3. MCP Inspector → `get-approved-procedure` `{"issueKey": "TROD-51"}` → v1, same steps, teams, counts. Crop the client to the result (no token, no account email).
4. Procedure page → **Download skill.md** → *Downloaded …* (fallback: **No file? Copy skill.md instead** → preview).

### S6 · 2:55 Guard
1. Rovo Chat → new chat → **Trodden procedure guide** → *What are the steps for TROD-52?* → "There is no approved procedure for this work type." Hold.

### S7 · 3:10 Drift → v2 → history
1. Admin page → Sample workspace → **Simulate new work** → cut the progress → *10 sample cases resolved and queued for checking.*
2. TROD → **Trodden**: Status **Approved v1**, Drift **Drift: 1 open alert**. Wait off camera until the badge shows; never show or narrate the wait.
3. Click the badge → alert *… skipped* · *6 of the last 10 cases resolved after v1 was approved skipped Legal review.* · Cases that changed (6) · Cases that followed v1 (4).
4. **Revise to v2** → modal *Revise to v2?* → **Revise to v2** → cut the run → draft "Found from 60 resolved cases" (Finance approval 11 of 11; Legal review **Owner decides** 7 of 60).
5. **Approve v2** → modal with *Changes from v1* → **Approve v2** → flag **v2 approved** → **View history**: v2 **Current**, v1, *Changes from v1*, Teamwork Graph **Published** (crop the line if 0.5 was skipped).

### S8 · 3:40 End card
- `clips/endcard.mp4`. No take. If 0.5 (Teamwork Graph) was not done, drop "and Teamwork Graph" from the section 8 line and the card, then regenerate `ONLY="8"`.

## 3 · After the takes
1. Contact sheet per take; re-take freely (from 1.1 for scenes 3–7).
2. Re-read every on-screen label against the narration; fix lines, regenerate only those sections, re-run `captions.py`, copy `demo-video/captions.srt` to `media/video/captions.en.srt`.
3. `edit.json` → `python3 -I demo-video/assemble.py` → `ffprobe` duration ≤ 240 s.
4. Record on #46: the take list with timestamps, the Forge version, the trajectory report link, `ffprobe` output.
5. Owner uploads Public with `upload-kit.md` and the captions; the URL replaces `VIDEO_URL_PENDING` in README.md and goes into JUDGES.md.
