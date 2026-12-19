"""M2-08: scrub the user-search and Forge SQL captures into fixtures/.

Usage (from spikes/jira-rest/): python3 -I ./scripts/write_m208_fixtures.py <raw-dir> <repo-root>

<raw-dir> holds `user.json` (the asUser `usersearch` record reassembled from `forge logs`) and
`sqlprobe.json` (the web trigger response of the `sqlprobe` op). Jira bodies are scrubbed with
M0-03's `Scrubber`; Forge SQL results carry no data values (the scratch table holds IDs only).
"""

from __future__ import annotations

import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from write_fixtures import Scrubber, fixture  # noqa: E402

RECORDED = "2026-12-13"


def main() -> int:
    raw, root = Path(sys.argv[1]), Path(sys.argv[2])
    calls = next(iter(json.loads((raw / "user.json").read_text()).values()))["calls"]
    s = Scrubber()
    for c in calls:
        s.collect(c)
    jira = root / "fixtures" / "jira"
    for name, call in zip(("M2-08-user-assignable-search", "M2-08-user-assignable-search-empty"), calls):
        (jira / f"{name}.json").write_text(json.dumps(fixture(call, s, RECORDED), indent=1, sort_keys=True) + "\n")
    probe = json.loads((raw / "sqlprobe.json").read_text())["result"]
    out = root / "fixtures" / "sql"
    out.mkdir(exist_ok=True)
    names = {
        "guarded-insert-base0": "M2-08-guarded-insert-inserted",
        "guarded-insert-base0-again": "M2-08-guarded-insert-stale",
        "duplicate-key": "M2-08-duplicate-key-error",
        "select-max": "M2-08-select-max",
    }
    for step in probe:
        name = names.get(step["label"])
        if name is None:
            continue
        body = {"recorded": RECORDED, "label": step["label"], "ok": step["ok"]}
        body["result" if step["ok"] else "error"] = step["result" if step["ok"] else "error"]
        (out / f"{name}.json").write_text(json.dumps(body, indent=1, sort_keys=True) + "\n")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
