#!/usr/bin/env bash
# Throwaway M0-06 spike: POST one probe to the web trigger and keep the raw response (gitignored).
# Usage (from spikes/teamwork-graph/): ./scripts/probe.sh <capture-name> '<json input with "op">'
set -euo pipefail
here="$(cd "$(dirname "$0")/../../.." && pwd)"
raw="$here/docs/recon/teamwork-graph/raw"
url="$(cat "$here/docs/recon/teamwork-graph/wt-url")"
mkdir -p "$raw"
curl -sS --max-time 60 -X POST -H 'Content-Type: application/json' --data "$2" "$url" | jq . > "$raw/$1.json"
jq -c '{op, ms, error, success: .result.response.success, err: .result.response.error}' "$raw/$1.json"
