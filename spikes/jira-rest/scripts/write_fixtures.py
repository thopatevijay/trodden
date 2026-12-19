"""Throwaway M0-03 spike: turn raw probe captures into scrubbed fixtures under fixtures/jira/.

Usage (from spikes/jira-rest/): python3 -I ./scripts/write_fixtures.py <raw-dir> <out-dir>

<raw-dir> holds the web trigger responses (`<name>.json`, each `{op, mode, calls: [...]}`) and
`user.json` (the asUser records reassembled from `forge logs`). Each recorded call becomes one
fixture `{request, status, headers, body}`. Scrubbing: the cloud ID and any *.atlassian.net host;
every account ID is mapped to `acc-NN` in first-seen order (raw and URL-encoded), so the same person
lines up across files; pagination cursors become `npt-NN` (consistently, so paging replays); emails, display names, avatars, time zones and cookies are removed.
"""

from __future__ import annotations

import json
import re
import sys
import urllib.parse
from pathlib import Path
from typing import Any

SITE = re.compile(r"[a-z0-9-]+\.atlassian\.net")
EMAIL = re.compile(r"[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[a-z]{2,}")
UUID = re.compile(r"[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}")
CLOUD_URL = re.compile(r"/ex/jira/([0-9a-f-]{36})/")
DROP_HEADERS = {"set-cookie", "report-to", "nel"}

# (raw-file stem, call index or None for all) -> fixture name
WEBTRIGGER = {
    "P1-max50-p1": "P1-search-max50-page1", "P1-max50-p2": "P1-search-max50-page2",
    "P1-max100": "P1-search-max100", "P1-max5000": "P1-search-max5000", "P1-cap": "P1-search-site-cap",
    "P2-status-default-p1": "P2-bulkfetch-status-default", "P2-status-max10000-p1": "P2-bulkfetch-status-max10000",
    "P2-wide-default-p1": "P2-bulkfetch-wide-default", "P2-wide-max10000-p1": "P2-bulkfetch-wide-max10000",
    "P2-status-max100-p1": "P2-bulkfetch-status-max100-page1", "P2-status-max100-p2": "P2-bulkfetch-status-max100-page2",
    "P2-status-max100-p3": "P2-bulkfetch-status-max100-page3", "P2-status-max100-p4": "P2-bulkfetch-status-max100-page4",
}
MULTI = {
    "p3": ["P3-changelog-TRODJR-1", "P3-changelog-TRODJR-2", "P3-changelog-TRODJR-11"],
    "p4": ["P4-comments-endpoint", "P4-search-fields-comment"],
    "p8": ["P8-statuses-search", "P8-fields"],
}
USER = {
    "p5granted": ["P5-permissions-check-granted"], "p5denied": ["P5-permissions-check-denied"],
    "p5limit": ["P5-permissions-check-over-1000"],
    "p6": ["P6-mypermissions-browse-granted", "P6-mypermissions-browse-denied"],
    "p7": ["P7-project-without-browse-as-site-admin", "P7-issue-in-project-without-browse", "P7-issue-nonexistent"],
}


class Scrubber:
    def __init__(self) -> None:
        self.accounts: dict[str, str] = {}
        self.clouds: set[str] = set()
        self.tokens: dict[str, str] = {}

    def collect(self, value: Any) -> None:
        if isinstance(value, dict):
            for k, v in value.items():
                if k in ("accountId", "x-aaccountid") and isinstance(v, str) and v not in self.accounts:
                    self.accounts[v] = f"acc-{len(self.accounts) + 1:02d}"
                if k in ("nextPageToken", "token") and isinstance(v, str) and v and v not in self.tokens:
                    self.tokens[v] = f"npt-{len(self.tokens) + 1:02d}"
                self.collect(v)
        elif isinstance(value, list):
            for v in value:
                self.collect(v)
        elif isinstance(value, str):
            self.clouds.update(CLOUD_URL.findall(value))

    def text(self, s: str) -> str:
        for real, alias in self.accounts.items():
            s = s.replace(real, alias).replace(urllib.parse.quote(real, safe=""), alias)
        for real, alias in self.tokens.items():  # pagination cursors: opaque, but secret scanners flag them
            s = s.replace(urllib.parse.quote_plus(real), alias).replace(real, alias)
        for cloud in self.clouds:
            s = s.replace(cloud, "REDACTED-CLOUD-ID")
        s = SITE.sub("example.atlassian.net", s)
        return EMAIL.sub("REDACTED-EMAIL", s)

    def value(self, v: Any) -> Any:
        if isinstance(v, dict):
            user = "accountId" in v
            out: dict[str, Any] = {}
            for k, x in v.items():
                if k == "avatarUrls":
                    out[k] = {}
                elif k == "emailAddress":
                    out[k] = "REDACTED-EMAIL"
                elif user and k == "displayName":
                    out[k] = f"User {self.accounts.get(v['accountId'], 'acc-??')}"
                elif user and k == "timeZone":
                    continue
                else:
                    out[k] = self.value(x)
            return out
        if isinstance(v, list):
            return [self.value(x) for x in v]
        if isinstance(v, str):
            return self.text(v)
        return v


def fixture(call: dict[str, Any], s: Scrubber, recorded: str) -> dict[str, Any]:
    headers = {k: v for k, v in call["headers"].items() if k not in DROP_HEADERS}
    return s.value({"recorded": recorded, "request": call["request"], "status": call["status"], "headers": headers, "body": call["body"]})


def main() -> int:
    raw, out = Path(sys.argv[1]), Path(sys.argv[2])
    out.mkdir(parents=True, exist_ok=True)
    recorded = "2026-12-12"
    user = json.loads((raw / "user.json").read_text())
    user_calls = {k.split(".")[0]: v["calls"] for k, v in sorted(user.items(), key=lambda kv: int(kv[0].rsplit(".", 1)[1]))}
    named: list[tuple[str, dict[str, Any]]] = []
    for stem, name in WEBTRIGGER.items():
        named.append((name, json.loads((raw / f"{stem}.json").read_text())["calls"][-1]))
    for stem, names in MULTI.items():
        named += list(zip(names, json.loads((raw / f"{stem}.json").read_text())["calls"]))
    for op, names in USER.items():
        named += list(zip(names, user_calls[op]))
    s = Scrubber()
    burst = json.loads((raw / "p9.json").read_text())
    for _, call in named:
        s.collect(call)
    s.collect(burst["calls"])
    for name, call in named:
        (out / f"{name}.json").write_text(json.dumps(fixture(call, s, recorded), indent=1, sort_keys=True) + "\n")
    calls = burst["calls"]
    low = min(calls, key=lambda c: int(c["headers"].get("x-ratelimit-remaining", 10**6)))
    p9 = fixture(low, s, recorded)
    p9["request"] = {"method": "GET", "path": calls[0]["request"]["path"], "burst": len(calls), "elapsedMs": burst["result"]["elapsedMs"]}
    p9["body"] = {
        "note": "120 GETs issued in parallel from one invocation; headers above are from the response with the lowest x-ratelimit-remaining",
        "statusCounts": {str(st): sum(1 for c in calls if c["status"] == st) for st in sorted({c["status"] for c in calls})},
        "remaining": [int(c["headers"].get("x-ratelimit-remaining", -1)) for c in calls],
        "ms": [c["ms"] for c in calls],
    }
    (out / "P9-burst-120.json").write_text(json.dumps(p9, indent=1, sort_keys=True) + "\n")
    # M1-05's replay shape ({request: {body}, response: {status, body}}) plus the common fixture keys.
    for kind in ("granted", "denied"):
        f = json.loads((out / f"P5-permissions-check-{kind}.json").read_text())
        f["response"] = {"status": f["status"], "body": f["body"]}
        (out / f"permissions-check-{kind}.json").write_text(json.dumps(f, indent=1, sort_keys=True) + "\n")
    print(f"write_fixtures: {len(named) + 3} fixtures, {len(s.accounts)} account IDs mapped", file=sys.stderr)
    return 0


if __name__ == "__main__":
    sys.exit(main())
