# YouTube upload kit · Trodden demo (M4-03)

**File:** `media/raw/final.mp4` (local only; `*.mp4` is gitignored). 1920×1080, 30 fps, H.264 + AAC,
narration only. Duration: **3:54.6 (234.600 s, `ffprobe`)**, rendered 2026-12-18 (≤ 4:00 target, < 5:00 limit). Takes: `media/video/takes.md`.
**Captions:** `media/video/captions.en.srt` (English). Upload it in YouTube Studio → Subtitles. The
committed file is timed from the real voice-over (`captions.py`, 73 cues, 3:54); re-run it if any section's audio changes.
**Visibility:** **Public** (the rules require a public video). Not "Made for kids".
**Who uploads:** the owner, from the owner's channel (P-27), or a worker with the owner's approval on #46.

## Title (≤ 100 chars)

Trodden: turn resolved Jira work into the procedure your Rovo agents follow (Codegeist 2026)

## Description

Agents improvise procedures and written SOPs go stale, but the procedure a team actually follows is
already in its resolved Jira work. Trodden finds it from the event log, with "n of N cases" evidence
on every step and branch. The owner approves it as a versioned procedure, Trodden serves it to Rovo
agents, MCP clients, skill.md and Teamwork Graph, and it raises a drift alert when new work stops
following it.

Install on your Jira site: INSTALL_LINK_PENDING
Code and judges' guide: REPO_URL_PENDING

0:00 The problem
0:23 Before: a stock Rovo agent improvises
0:41 Find the procedure from 50 resolved cases
1:28 Approve v1
1:43 After: Rovo agent, issue panel, MCP client, skill.md
2:27 Guard: no approved procedure, and no skipped steps
2:44 Drift alert, revise to v2, history, Teamwork Graph
3:33 Any work type with enough resolved history

_(Chapter times: the section starts of the generated voice-over, `demo-video/audio/timeline.json`; checked against the final render, which keeps every section start.
Re-check them against the final render if the edit adds holds; the first chapter must stay 0:00.)_

Notes:
- Everything shown is the real app on an Atlassian developer site, recorded in real time. Nothing is
  sped up; waits for the LLM are cut, never accelerated.
- The data is Trodden's sample workspace: 50 fictional refund cases the app creates in Jira, with
  teams, not people. "Simulate new work" resolves 10 more sample cases to show drift.
- Every step, branch and count comes from the Jira event log; the LLM (Claude through Forge LLM)
  only suggests wording, and the owner approves.
- The "Before" scene uses Rovo's stock agent, not Trodden's.
- Narration is AI-generated (text to speech). No music.
- Built for Codegeist 2026 (Apps for Business Teams).

Tags: Atlassian, Forge, Jira, Rovo, MCP, Teamwork Graph, Codegeist, AI agents, SOP, process mining

## After upload (owner)

1. In YouTube Studio confirm Visibility = **Public**, and the captions track is published.
2. Open the URL in a private window (logged out) and check it plays.
3. Post the URL and the duration on #46. (Done: uploaded 2026-12-19, https://youtu.be/EtNKTFAAqbg, 3:54.6, Public.)
   Original step: A worker replaces the video placeholder in `README.md` and
   adds the URL to `JUDGES.md`, then runs the M4-03 Validation Gate.

## Uploaded

- URL: https://youtu.be/EtNKTFAAqbg
- Upload date: 2026-12-19 (owner, Public; oEmbed HTTP 200)
- Duration: 3:54.6
