# OFFLINE ONLY. Part of the pm4py cross-check (M3-10). pm4py is AGPL-3.0: nothing under offline/
# is ever bundled, imported from src/ or static/, or listed in package.json (ADR-0007, ADR-0019).
"""Builds the cross-check event log from a public Jira project's changelogs.

Source: the Apache Software Foundation's public Jira (read-only REST API, no credentials).
Output: one row per status event, the shape our history module builds (ADR-0024): case = issue ID,
activity = ``status:<statusId>``, timestamp in epoch ms. The issue's creation is a synthetic event
carrying its initial status, as the collect consumer does (M2-03).

Raw API pages are cached under ``offline/data/`` (gitignored), so a re-run reads the cache and gives
the same log byte for byte. Uses the standard library only.
"""

from __future__ import annotations

import argparse
import csv
import json
import os
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime
from pathlib import Path
from typing import Any

REPO = Path(__file__).resolve().parents[2]
BASE = "https://issues.apache.org/jira/rest/api/2"
# The dataset: one issue type of one project, a fixed resolution window, ordered for stable paging.
# ARROW's Jira is archived read-only (the project moved to GitHub Issues), so this set is frozen.
DATASET = {
    "id": "asf-arrow-bug-2021h1",
    "source": "Apache Software Foundation public Jira, https://issues.apache.org/jira (REST API v2, anonymous)",
    "project": "ARROW",
    "issueType": "Bug",
    "jql": 'project = ARROW AND issuetype = Bug AND resolution is not EMPTY '
    'AND resolved >= "2021-01-01" AND resolved < "2021-07-01" ORDER BY key ASC',
}
PAGE = 100
TIMEOUT_S = 60
FIELDS = "created,resolutiondate,issuetype,project,status"
HEADER = ["case_id", "project_id", "issue_type_id", "resolved_at", "change_id", "activity", "timestamp"]


def get_json(url: str, attempts: int = 5) -> Any:
    """GET with a timeout; honours 429 Retry-After and retries transient 5xx."""
    req = urllib.request.Request(url, headers={"Accept": "application/json", "User-Agent": "offline-crosscheck/1.0"})
    for attempt in range(attempts):
        try:
            with urllib.request.urlopen(req, timeout=TIMEOUT_S) as resp:
                return json.load(resp)
        except urllib.error.HTTPError as err:
            if err.code == 429 or err.code >= 500:
                wait = int(err.headers.get("Retry-After") or 0) or 2 ** (attempt + 1)
                print(f"build_log: HTTP {err.code}, retrying in {wait}s", file=sys.stderr)
                time.sleep(wait)
                continue
            raise
    raise RuntimeError(f"build_log: giving up on {url}")


def cached(path: Path, url: str) -> Any:
    if path.exists():
        return json.loads(path.read_text())
    data = get_json(url)
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(".tmp")
    tmp.write_text(json.dumps(data, sort_keys=True))
    os.replace(tmp, path)
    time.sleep(1)  # be polite to a volunteer-run server
    return data


def fetch_issues(data_dir: Path) -> list[dict[str, Any]]:
    issues: list[dict[str, Any]] = []
    start = 0
    while True:
        query = urllib.parse.urlencode(
            {"jql": DATASET["jql"], "startAt": start, "maxResults": PAGE, "fields": FIELDS, "expand": "changelog"}
        )
        page = cached(data_dir / f"search-{start:05d}.json", f"{BASE}/search?{query}")
        for issue in page["issues"]:
            log = issue.get("changelog", {})
            if log.get("total", 0) > len(log.get("histories", [])):
                full = cached(data_dir / f"issue-{issue['id']}.json", f"{BASE}/issue/{issue['id']}?expand=changelog&fields={FIELDS}")
                issue["changelog"] = full["changelog"]
            issues.append(issue)
        start += len(page["issues"])
        if not page["issues"] or start >= page["total"]:
            return issues


def epoch_ms(stamp: str) -> int:
    return int(datetime.strptime(stamp, "%Y-%m-%dT%H:%M:%S.%f%z").timestamp() * 1000)


def rows_for(issue: dict[str, Any]) -> list[list[str | int]]:
    f = issue["fields"]
    status_items = [
        (h, item)
        for h in issue.get("changelog", {}).get("histories", [])
        for item in h.get("items", [])
        if item.get("field") == "status" and item.get("fieldtype") == "jira"
    ]
    status_items.sort(key=lambda hi: (epoch_ms(hi[0]["created"]), int(hi[0]["id"])))
    initial = status_items[0][1]["from"] if status_items else f["status"]["id"]
    base: list[str | int] = [issue["id"], f["project"]["id"], f["issuetype"]["id"], epoch_ms(f["resolutiondate"])]
    rows = [base + ["created", f"status:{initial}", epoch_ms(f["created"])]]
    rows += [base + [h["id"], f"status:{item['to']}", epoch_ms(h["created"])] for h, item in status_items]
    return rows


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--out", required=True, type=Path)
    ap.add_argument("--data", type=Path, default=REPO / "offline" / "data" / DATASET["id"])
    args = ap.parse_args()

    issues = fetch_issues(args.data)
    rows = [r for issue in sorted(issues, key=lambda i: int(i["id"])) for r in rows_for(issue)]
    args.out.parent.mkdir(parents=True, exist_ok=True)
    with args.out.open("w", newline="") as fh:
        w = csv.writer(fh, lineterminator="\n")
        w.writerow(HEADER)
        w.writerows(rows)
    (args.out.parent / "dataset.json").write_text(json.dumps({**DATASET, "cases": len(issues)}, indent=2, sort_keys=True) + "\n")
    print(f"build_log: {len(issues)} cases, {len(rows)} events -> {args.out}", file=sys.stderr)
    return 0


if __name__ == "__main__":
    sys.exit(main())
