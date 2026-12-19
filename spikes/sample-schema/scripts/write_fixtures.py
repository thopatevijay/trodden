"""Throwaway M0-02 spike: turn `forge logs` output into scrubbed fixtures.

Usage (from spikes/sample-schema/): python3 -I ./scripts/write_fixtures.py <forge-logs.txt> <out-dir>

The resolver logs each step's outcome as chunked `TSPKLOG|<step>.<mode>.<run>.<ts>|i/n|<json>` lines
(site host, cloud ID and the clicking admin's account ID already scrubbed). This reassembles them,
scrubs again (emails, display names, avatars, time zones, any account ID, the site host), merges
the T1a-T1d teardown parts into T1, and writes `<step>.<mode>.<run>.json`. The final verification
(`V.asUser.final`) is written as `T1.verify.json`; earlier ones as `T1.verify.<run>.json`.
"""

from __future__ import annotations

import collections
import json
import re
import sys
from pathlib import Path
from typing import Any

LINE = re.compile(r"TSPKLOG\|([^|]+)\|(\d+)/(\d+)\|(.*)$")
EMAIL = re.compile(r"[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[a-z]{2,}")
SITE = re.compile(r"[a-z0-9-]+\.atlassian\.net")
ACCOUNT = re.compile(r"(712020:[0-9a-f-]+|\b[0-9a-f]{24}\b)")
GRAVATAR = re.compile(r"https://secure\.gravatar\.com/avatar/[^\"\s]+")
RUN = {"run1": "run1", "run2": "run2"}


def assemble(path: Path) -> dict[str, Any]:
    chunks: dict[str, dict[int, str]] = collections.defaultdict(dict)
    totals: dict[str, int] = {}
    for line in path.read_text().splitlines():
        m = LINE.search(line)
        if m:
            chunks[m[1]][int(m[2])] = m[4]
            totals[m[1]] = int(m[3])
    out = {}
    for key, parts in chunks.items():
        if len(parts) != totals[key]:
            raise SystemExit(f"write_fixtures: incomplete record {key}: {len(parts)}/{totals[key]} chunks")
        out[key] = json.loads("".join(parts[i] for i in range(1, totals[key] + 1)))
    return out


def scrub(value: Any) -> Any:
    if isinstance(value, dict):
        out: dict[str, Any] = {}
        is_user = "accountId" in value
        for k, v in value.items():
            if k == "emailAddress":
                out[k] = "REDACTED-EMAIL"
            elif k == "accountId":
                out[k] = "REDACTED-ACCOUNT-ID"
            elif k == "avatarUrls":
                out[k] = {}
            elif is_user and k == "displayName":
                out[k] = "REDACTED-NAME"
            elif is_user and k == "timeZone":
                continue
            else:
                out[k] = scrub(v)
        return out
    if isinstance(value, list):
        return [scrub(v) for v in value]
    if isinstance(value, str):
        s = EMAIL.sub("REDACTED-EMAIL", value)
        s = GRAVATAR.sub("REDACTED-AVATAR-URL", s)
        s = SITE.sub(lambda m: m[0] if m[0] == "example.atlassian.net" else "example.atlassian.net", s)
        return ACCOUNT.sub("REDACTED-ACCOUNT-ID", s)
    return value


def main() -> int:
    logs, out_dir = Path(sys.argv[1]), Path(sys.argv[2])
    out_dir.mkdir(parents=True, exist_ok=True)
    records = assemble(logs)
    teardown: dict[tuple[str, str], dict[str, Any]] = collections.defaultdict(dict)
    written = 0
    for key in sorted(records, key=lambda k: int(k.rsplit(".", 1)[1])):
        step, mode, run, _ts = key.split(".")
        rec = scrub(records[key])
        if step.startswith("T1") and len(step) == 3:
            teardown[(mode, run)][step] = rec
            continue
        if step == "V":
            name = "T1.verify.json" if run == "final" else f"T1.verify.{run}.json"
        else:
            name = f"{step}.{mode}.{RUN.get(run, run)}.json"
        (out_dir / name).write_text(json.dumps(rec, indent=2, sort_keys=True) + "\n")
        written += 1
    for (mode, run), parts in teardown.items():
        merged = {
            "step": "T1", "mode": mode, "run": run, "parts": parts,
            "ok": all(p["ok"] for p in parts.values()),
            "wallMs": sum(p["wallMs"] for p in parts.values()),
            "callCount": sum(p["callCount"] for p in parts.values()),
        }
        (out_dir / f"T1.{mode}.{run}.json").write_text(json.dumps(merged, indent=2, sort_keys=True) + "\n")
        written += 1
    print(f"write_fixtures: {len(records)} records -> {written} fixtures in {out_dir}", file=sys.stderr)
    return 0


if __name__ == "__main__":
    sys.exit(main())
