"""M2-07: scrub the evidence-lookup captures (issue bulkfetch, summary) into fixtures/jira/.

Usage (from spikes/jira-rest/): python3 -I ./scripts/write_m207_fixtures.py <raw-dir> <out-dir>

<raw-dir> holds `evidenceApp.json` (the web trigger response) and `user.json` (the asUser record
reassembled from `forge logs`). Scrubbing is M0-03's `Scrubber` (write_fixtures.py).
"""

from __future__ import annotations

import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from write_fixtures import Scrubber, fixture  # noqa: E402


def main() -> int:
    raw, out = Path(sys.argv[1]), Path(sys.argv[2])
    app = json.loads((raw / "evidenceApp.json").read_text())["calls"][0]
    user = next(iter(json.loads((raw / "user.json").read_text()).values()))["calls"][0]
    s = Scrubber()
    s.collect(app)
    s.collect(user)
    for name, call in (("M2-07-issue-bulkfetch-as-user", user), ("M2-07-issue-bulkfetch-as-app", app)):
        (out / f"{name}.json").write_text(json.dumps(fixture(call, s, "2026-12-12"), indent=1, sort_keys=True) + "\n")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
