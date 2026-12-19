# Trodden demo video: take list (M4-03)

Recorded 2026-12-18 on the dev site, Trodden installed from the **production** environment at
**5.2.0** (= `v1.0.0`), from a freshly loaded sample. Chrome in macOS full screen on the built-in
display, zoom 110 %, real macOS pointer captured by ffmpeg/avfoundation at 30 fps. Nothing sped up;
waits are cut. Raw takes: `media/raw/takes/` (local, gitignored). Final render: `media/raw/final.mp4`
(local, gitignored), 234.600 s.

Times are UTC (take start).

| Take | Start (UTC) | Length | Shot list | Takes | Result |
|---|---|---|---|---|---|
| s2 | 16:18:36 | 80.4 s | S2 stock Rovo agent on TROD-51 | 2 | Take 1 discarded: the paste didn't land. Take 2 kept: "I couldn't find a written refund procedure…", steps from the status names, "Nothing I found says what the limit is", no team. Matches the section 2 line |
| s3 | 16:22:54 | 254.2 s | S3 Find the procedure, evidence, owner wording, SOP; S4 Approve v1 | 1 | Kept. Draft from 50 cases, Wording by Claude Haiku, no "Resolved between" line; 9 of 9 (popover, 9 items), 7 of 7; Edit wording → "Log the refund request", Edited by owner, 50 of 50; sample SOP, 5 matches confirmed, Practised not written 2, Written never practised 1 (0 of 31); Approve v1 modal 6 steps, 2 splits, 1 exception, 1 edited by you → Approved v1. One "Paste the SOP text first" error (first click missed) and the owner picker (names) are cut from the edit |
| s5a | 16:27:44 | 121.5 s | S5 agent + issue panel | 1 | Kept. Trodden procedure guide: 6 steps with teams, owner wording on step 1, "v1, approved 2026-12-18 by the procedure owner". Panel: Approved v1, Now step 2 of 6, Next Finance approval 9 of 9, Because Amount is 720 (> 500), Agents "Rovo agent read v1 at …" |
| s5b | 16:29:58 | 68.8 s | S5 MCP Inspector | 1 | Kept. get-approved-procedure TROD-51 → v1, 6 steps, teams, n/N; check-case TROD-51 → current 2 Check amount, next 3 Finance approval (Amount > 500, 9 of 9) |
| s5c | 16:31:46 | 12.0 s | S5 panel after MCP | 1 | Kept. Agents "MCP client read v1 at …" |
| s5d | 16:32:47 | 18.2 s | S5 skill.md | 2 | Take 1 discarded: Download opened the macOS save dialog (local file list in frame); cancelled, nothing saved. Take 2 kept: the documented fallback "No file? Copy skill.md instead" → skill.md preview for v1 |
| s6a | 16:33:49 | 76.1 s | S6 guard and hold | 1 | Kept, held on the first try. TROD-52: "There is no approved procedure for this work type." Skip prompt: all six steps incl. Legal review, "I cannot skip the legal check even if it is urgent… ask the procedure owner to approve a new version." Matches the section 6 line |
| s7 | 16:35:30 | 104.8 s | S7 admin LLM use, pause, simulate | 1 | Kept. Today's LLM use 5,807 of 400,000 tokens; Pause → Paused by admin (turned back off, cut); Simulate → "10 sample cases resolved and queued for checking." Recent-runs timings cropped by the zoom |
| s7d | 16:37:33 | 124.6 s | S7 drift, v2, history | 1 | Kept. Drift: 1 open alert; 6 of the last 10 skipped Legal review; 4 of 10 followed v1; three decisions; Revise to v2 → draft from 60 cases, Finance 11 of 11, Legal Owner decides 7 of 60; Approve v2 (Changes from v1) → history v2 Current, Count changed Finance approval 9 of 9 → 11 of 11, Condition changed Account type = Enterprise → Owner decides, Teamwork Graph Published |
| s8 | 16:40:14 | 18.0 s | S8 TRODJR Task | 1 | Kept. TRODJR Task draft from 60 resolved cases, teams only, no names |
| s7s | 16:47:22 | 16.3 s | S7b Rovo Search (later take) | 1 | Kept. Search all apps → Trodden procedures (1) → "Refund over policy limit (v2) · Document", snippet "DATA: approved procedure v2…". Only v2 was in the source (no stale v1). "Updated … ago" masked |

## Edit notes
- Edit decision list: `demo-video/edit.json` (local). Every shot is a 16:9 window of the full-screen take; nothing is sped up. One 6 s still of the S3 start page (held first frame) covers the opening line.
- Masked in the edit: the "How can I help, <first name>?" Rovo greeting (S2, S5 first shots), the browser extension's floating button (bottom-left), the search result's "Updated … ago".
- Cut from the edit: the owner picker (people list), the LLM progress and skeletons, the admin "Read in … ms" timings.
- Name/host check: OCR of every second of the render finds no person's name, email, site hostname or local address.
