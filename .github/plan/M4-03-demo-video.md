---
title: "M4-03 · Demo video: script, voice-over, real takes, captions, upload (≤ 4 min)"
milestone: "M4 · Submission"
labels: ["docs", "owner"]
blocked_by: ["M3-GATE", "M4-07", "M4-08", "M4-09", "M4-10"]
estimate: "6h"
resources: ["DEV_SITE"]
needs: ["P-06", "P-08", "P-12", "P-14", "P-15", "P-16", "P-22", "P-27", "P-28", "P-33"]
---

## Context

The video is a required artefact and a disqualifier: public on YouTube, **under 5:00**, no
unlicensed music or trademarks, and the app must work **exactly as shown** (PROJECT.md §1). It
carries most of **Presentation** and shapes how judges read every other criterion. The storyboard in
PROJECT.md §2 targets **≤ 4:00**: show the pain first, then one crisp core loop.

Every frame is the real product on the real dev site with the real sample (PROJECT.md §9.1: no
mocks, no demo mode). The "Before" scene uses a **stock** Rovo agent and the narration says so. No
claim in the narration goes beyond `docs/evidence/`: no "agent adherence %", no "Rovo returns it
first", accuracy only per noise level, no durations on sample data (ADR-0021). The trajectory eval
(≥ 20 runs, M2-10, ADR-0014) must be green before the "After" scene is recorded.

The global `/demo-video` skill may drive the work (script, AI voice-over, real-time screen takes
with the real pointer, cards, edit, captions, upload kit). Its default ≤ 3 min target is overridden
here by the storyboard's ≤ 4:00.

## Scope

1. **Script** `media/video/script.md`: one block per storyboard scene with its timecode, what is on
   screen, and the narration; every number on screen or in narration cites
   `docs/evidence/sample-expected.json` or a `docs/evidence/` file:

   | Time | Scene |
   |---|---|
   | 0:00 | Pain: the verified quotes from PROJECT.md §2 on screen (text only, attributed to their public source; no third-party logos) |
   | 0:30 | Before: a stock Rovo agent improvises steps for a $720 enterprise refund (narration says "stock agent") |
   | 1:00 | "Find the procedure" on the 50 sample cases; click "9 of 9" to open the evidence; paste the SOP: two practised-but-unwritten steps, one written-but-never-practised |
   | 1:50 | Approve v1 |
   | 2:15 | After: Trodden's agent follows v1, names the finance-approval team and the legal check, cites "v1, approved by…"; the issue panel shows "agent read v1 at …"; an MCP client gets the same procedure; show `skill.md` |
   | 2:55 | Guard: a work type with no procedure gets "No approved procedure" |
   | 3:10 | "Simulate new work" → six refunds skip the legal check → drift alert → revise to v2 → version history |
   | 3:40 | Generality, future vision, bonus modules on screen |

2. **Voice**: the owner records the voice-over, **or** approves an AI voice-over generated from the
   script (the approval recorded on this issue). Any voice tool's key is an M0-00 prerequisite; no
   new key is introduced here
3. **Takes**: real-time screen takes on the dev site from a freshly loaded sample, on the production
   environment the judges install (record the Forge version shown on the issue; M4-GATE re-runs
   the storyboard on the v1.0 release from M4-06 and compares). Raw takes in `media/raw/`
   (gitignored)
4. **Edit**: cards for scenes 0:00 and 3:40; no music, or only a track whose licence permits this
   use, recorded in `media/video/LICENSES.md` with its source and licence text link
5. **Captions**: `media/video/captions.en.srt`, uploaded to YouTube with the video
6. **Upload**: YouTube, **Public**, title and description from `media/video/upload-kit.md`
   (description links the repo and the installation link); the URL goes into `README.md`
   (replacing `VIDEO_URL_PENDING`) and `JUDGES.md`. The owner uploads, or approves the worker's
   upload, from the owner's channel

## Out of scope

- Changing the product to suit a take: a defect found while recording becomes a fix ticket
- The Devpost text (M4-04)
- Mock screens, staged data or edited-in numbers

## Acceptance Criteria

- [ ] `media/video/script.md` covers all eight scenes with timecodes; every number cites its
      evidence file
- [ ] The final render is ≤ 240 s (target) and < 300 s (hard limit): `ffprobe` output on the issue
- [ ] Every frame comes from real takes on the dev site; raw take list with timestamps on the issue
- [ ] The trajectory eval run used before recording the "After" scene is linked on the issue
- [ ] No music, or a licence recorded in `media/video/LICENSES.md`; no third-party logos or
      trademarks beyond the Atlassian products the app runs in
- [ ] The narration contains none of: "adherence", "returns it first", durations on sample data
- [ ] The owner recorded the voice or approved the AI voice-over (comment on the issue)
- [ ] Captions file present and uploaded
- [ ] The YouTube video is **Public** (the owner confirms in YouTube Studio; the oEmbed check below
      only proves it is not private) and its URL is in `README.md` and `JUDGES.md`

## Deliverables

- `media/video/script.md`, `media/video/captions.en.srt`, `media/video/upload-kit.md`,
  `media/video/LICENSES.md`
- The final render (local only; `*.mp4` is gitignored) and the public YouTube URL

## Validation Gate

```bash
set -euo pipefail
for t in 0:00 0:30 1:00 1:50 2:15 2:55 3:10 3:40; do grep -qF "$t" media/video/script.md || { echo "missing scene $t"; exit 1; }; done
! grep -niE 'adherence|returns it first' media/video/script.md media/video/captions.en.srt || exit 1
FINAL="${FINAL:-media/raw/final.mp4}"   # path of the local final render
d=$(ffprobe -v error -show_entries format=duration -of csv=p=0 "$FINAL")
awk -v d="$d" 'BEGIN { if (d >= 300) { print "over the 5:00 limit: " d; exit 1 } if (d > 240) print "WARN over 4:00 target: " d; else print "duration ok: " d }'
URL=$(grep -oE 'https://(www\.)?(youtube\.com/watch\?v=|youtu\.be/)[A-Za-z0-9_-]+' README.md | head -1)
[ -n "$URL" ] && grep -qF "$URL" JUDGES.md
! grep -q VIDEO_URL_PENDING README.md || exit 1
curl -fsS "https://www.youtube.com/oembed?format=json&url=$URL" >/dev/null && echo "video reachable"
```

## Handoff → M4-04 (video URL in the Devpost form), M4-GATE (storyboard re-run against v1.0)

Comment with the YouTube URL, the duration, the Forge version the takes were recorded on, and the
owner's voice decision.
