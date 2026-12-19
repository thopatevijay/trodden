#!/usr/bin/env bash
# Trodden (M4-03): title cards for scenes 0:00 and 3:40. Text only, no logos. Every line comes from
# the internal project spec §2 (quotes, verbatim) and §11 (vision), or the manifest's modules.
# Setup: cp -R ~/.claude/templates/demo-video demo-video && cp media/video/cards.sh demo-video/ && ln -sf ../media/video/script.md demo-video/DEMO_SCRIPT.md
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"
C=demo-video/clips; B=demo-video/build/cards; mkdir -p "$C" "$B"
FONT=/System/Library/Fonts/Helvetica.ttc
SERIF=/System/Library/Fonts/Supplemental/Georgia.ttf
# Atlaskit light theme neutrals and brand blue (re-check against a take frame).
BG='#FFFFFF'; INK='#172B4D'; MUTED='#626F86'; ACCENT='#0C66E4'

clip() { ffmpeg -y -loglevel error -loop 1 -framerate 30 -i "$B/$1.png" -t "$2" \
  -c:v libx264 -preset medium -crf 18 -pix_fmt yuv420p "$C/$1.mp4"; }

magick -size 1920x1080 "xc:$BG" \
  -font "$SERIF" -fill "$INK" -pointsize 60 -gravity northwest -annotate +160+120 "Agents improvise. Written procedures rot." \
  -font "$FONT" -fill "$INK" -pointsize 40 -annotate +160+300 "“fabricated content — steps, commands, and details that" \
  -annotate +160+352 "do NOT appear on the actual Confluence page”" \
  -fill "$MUTED" -pointsize 28 -annotate +160+415 "Atlassian Community, Rovo questions · June 2026" \
  -fill "$INK" -pointsize 40 -annotate +160+530 "“unable to get it to work consistently”" \
  -fill "$MUTED" -pointsize 28 -annotate +160+593 "Atlassian Community, Rovo questions · 2026" \
  -fill "$INK" -pointsize 40 -annotate +160+708 "“at least half of them were out of date”" \
  -fill "$MUTED" -pointsize 28 -annotate +160+771 "Hacker News comment, on runbooks · July 2022" \
  -fill "$ACCENT" -pointsize 40 -annotate +160+900 "The real procedure is already in your resolved Jira work." \
  "$B/quotes.png"
clip quotes 30

magick -size 1920x1080 "xc:$BG" \
  -font "$SERIF" -fill "$INK" -pointsize 130 -gravity north -annotate +0+110 "Trodden" \
  -font "$FONT" -fill "$INK" -pointsize 42 -annotate +0+290 "The procedure your team actually follows, approved," \
  -annotate +0+345 "served to Rovo agents, MCP clients, skill.md and Teamwork Graph." \
  -fill "$MUTED" -pointsize 34 -gravity northwest -annotate +330+450 "Any work type with 30+ resolved items" \
  -annotate +330+505 "Rovo agent, action and skill" \
  -annotate +330+560 "Atlassian MCP (rovo:mcp) and skill.md" \
  -annotate +330+615 "Teamwork Graph connector" \
  -annotate +330+670 "Drift alerts on new work" \
  -fill "$INK" -pointsize 34 -annotate +330+770 "Next: Confluence SOP sync · an organisation-wide procedure library" \
  -fill "$ACCENT" -pointsize 40 -gravity north -annotate +0+880 "Installation link and repository in the description" \
  "$B/endcard.png"
clip endcard 20
echo "cards: $(ls "$C" | tr '\n' ' ')"
