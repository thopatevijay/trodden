"""Throwaway M0-04 spike: write fixtures/llm/*.json from the raw KVS records the result web trigger returned.

Usage: python3 -I spikes/llm/scripts/write_fixtures.py <raw-dir> <out-dir>

Each fixture is {probe, where, recorded, ms, request, response | error, usage_usd}. The request is the
exact prompt sent (model, messages, tools, tool_choice, options); there are no secrets in it.
USD is computed from `usage` at Haiku 5.5's listed rate: 5 credits per 1M tokens in and out,
$0.10 per input credit and $0.50 per output credit, i.e. $0.50 / $2.50 per 1M tokens.
"""

from __future__ import annotations

import json
import sys
from pathlib import Path

NAMES = {
    "L0": "L0-list-models", "L1": "L1-label-steps-forced-tool", "L2-run1": "L2-label-steps-run1",
    "L2-run2": "L2-label-steps-run2", "L2-run3": "L2-label-steps-run3", "L3": "L3-injected-status-name",
    "L4": "L4-sop-mapping", "L5": "L5-comment-suggestions", "L6": "L6-temperature",
    "L7": "L7-unknown-model", "L8": "L8-moderation-card-number", "L9": "L9-resolver-timed",
    "L10": "L10-max-completion-tokens-50",
}
IN, OUT = 0.5 / 1e6, 2.5 / 1e6


def main() -> int:
    raw, out = Path(sys.argv[1]), Path(sys.argv[2])
    out.mkdir(parents=True, exist_ok=True)
    for stem, name in NAMES.items():
        rec = json.loads((raw / f"{stem}.json").read_text())
        fx = {k: rec[k] for k in ("probe", "where", "ms", "request") if k in rec}
        fx["recorded"] = rec["at"]
        if "response" in rec:
            fx["response"] = rec["response"]
            u = rec["response"].get("usage") or {}
            fx["usage_usd"] = round(u.get("input_tokens", 0) * IN + u.get("output_tokens", 0) * OUT, 6)
        else:
            fx["error"] = rec["error"]
            fx["usage_usd"] = 0
        (out / f"{name}.json").write_text(json.dumps(fx, indent=1, sort_keys=True) + "\n")
    print(f"write_fixtures: {len(NAMES)} fixtures", file=sys.stderr)
    return 0


if __name__ == "__main__":
    sys.exit(main())
