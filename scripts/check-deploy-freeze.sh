#!/usr/bin/env bash
# Production deploy freeze by date (M4-06; ADR-0009, ADR-0016). `app.rovo` becomes required on
# 5 Jan 2027 and judging runs 5 Jan -> 3 Feb 2027, so production freezes before 22 Dec 00:00 IST.
# The production job in .github/workflows/deploy.yml runs this as its first step; development and
# staging deploys do not. The cutoff is fixed here on purpose: lifting it needs an ADR update, not a flag.
#
#   ./scripts/check-deploy-freeze.sh                        # checks the current UTC time
#   ./scripts/check-deploy-freeze.sh 2026-12-21T18:29:59Z   # exit 0
#   ./scripts/check-deploy-freeze.sh 2026-12-21T18:30:00Z   # exit 1 (frozen)
set -euo pipefail

FREEZE_AT='2026-12-21T18:30:00Z'
NOW="${1:-$(date -u +%Y-%m-%dT%H:%M:%SZ)}"

# ISO 8601 -> epoch seconds with Node (same on GNU and BSD date, which differ on parsing flags).
to_epoch() {
  node -e '
    const s = process.argv[1];
    const ms = Date.parse(s);
    if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/.test(s) || Number.isNaN(ms)) {
      process.exit(2);
    }
    console.log(Math.floor(ms / 1000));
  ' "$1"
}

if ! now_s=$(to_epoch "$NOW"); then
  echo "::error title=Freeze check::'$NOW' is not an ISO 8601 time with a zone (e.g. 2026-12-21T18:29:59Z)" >&2
  exit 2
fi
freeze_s=$(to_epoch "$FREEZE_AT")

if [ "$now_s" -ge "$freeze_s" ]; then
  echo "::error title=Production is frozen::$NOW is at or after the freeze ($FREEZE_AT, 22 Dec 00:00 IST). Production deploys are frozen for judging (ADR-0009). Nothing was deployed. Lifting the freeze needs an ADR update."
  exit 1
fi
echo "deploy freeze: $NOW is before $FREEZE_AT, production deploys allowed"
