"""Throwaway M0-06 spike: turn raw web-trigger captures into scrubbed fixtures under fixtures/teamwork-graph/.

Usage (from spikes/teamwork-graph/): python3 -I ./scripts/write_fixtures.py <raw-dir> <out-dir> [<map.json>]

Every `<raw-dir>/<name>.json` becomes `<out-dir>/<name>.json`. Scrubbing, consistent across files:
- literal values from the optional local map (`{"<real>": "<placeholder>"}`, gitignored), applied first
  (cloud ID, site name, group names and IDs, so they read as `cloud-01`, `group-in-01`, …)
- any *.atlassian.net host -> example.atlassian.net
- Atlassian account IDs (`712020:<uuid>`, `557058:<uuid>`, 24-hex) -> `acc-NN` in first-seen order
- any remaining UUID -> `id-NN` in first-seen order
- e-mail addresses -> `user@example.com`; avatar URLs dropped
"""

from __future__ import annotations

import json
import re
import sys
from pathlib import Path
from typing import Any

SITE = re.compile(r"[a-z0-9-]+\.atlassian\.net")
EMAIL = re.compile(r"[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[a-z]{2,}")
ACCOUNT = re.compile(r"\b(?:\d{6}:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|[0-9a-f]{24})\b")
UUID = re.compile(r"[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}")
DROP_KEYS = {"avatarUrls", "avatarUrl", "picture", "emailAddress", "timeZone", "locale"}


class Scrubber:
    def __init__(self, literal: dict[str, str]) -> None:
        # Longest first, so a cloud ID inside a longer ARI is not split by a shorter key.
        self.literal = sorted(literal.items(), key=lambda kv: -len(kv[0]))
        self.accounts: dict[str, str] = {}
        self.ids: dict[str, str] = {}

    def _map(self, table: dict[str, str], prefix: str, value: str) -> str:
        if value not in table:
            table[value] = f"{prefix}-{len(table) + 1:02d}"
        return table[value]

    def text(self, s: str) -> str:
        for real, placeholder in self.literal:
            s = s.replace(real, placeholder)
        s = SITE.sub(lambda m: "example.atlassian.net" if m.group(0) != "example.atlassian.net" else m.group(0), s)
        s = EMAIL.sub("user@example.com", s)
        s = ACCOUNT.sub(lambda m: self._map(self.accounts, "acc", m.group(0)), s)
        return UUID.sub(lambda m: self._map(self.ids, "id", m.group(0)), s)

    def value(self, v: Any) -> Any:
        if isinstance(v, str):
            return self.text(v)
        if isinstance(v, list):
            return [self.value(x) for x in v]
        if isinstance(v, dict):
            return {self.text(k): self.value(x) for k, x in v.items() if k not in DROP_KEYS}
        return v


def main(raw_dir: Path, out_dir: Path, map_file: Path | None) -> None:
    literal: dict[str, str] = json.loads(map_file.read_text()) if map_file else {}
    scrub = Scrubber(literal)
    out_dir.mkdir(parents=True, exist_ok=True)
    for raw in sorted(raw_dir.glob("*.json")):
        data = json.loads(raw.read_text())
        (out_dir / raw.name).write_text(json.dumps(scrub.value(data), indent=2) + "\n")
        print(f"wrote {out_dir / raw.name}")
    print(f"accounts mapped: {len(scrub.accounts)}, other ids mapped: {len(scrub.ids)}")


if __name__ == "__main__":
    if len(sys.argv) not in (3, 4):
        sys.exit(__doc__)
    main(Path(sys.argv[1]), Path(sys.argv[2]), Path(sys.argv[3]) if len(sys.argv) == 4 else None)
