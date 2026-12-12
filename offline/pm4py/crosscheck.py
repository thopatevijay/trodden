# OFFLINE ONLY. Part of the pm4py cross-check (M3-10). pm4py is AGPL-3.0: nothing under offline/
# is ever bundled, imported from src/ or static/, or listed in package.json (ADR-0007, ADR-0019).
"""Cross-checks our miner's output against pm4py on the same event log.

Inputs: ``events.csv`` (build_log.py) and ``ours.json`` (scripts/offline/mine-csv.mjs).
pm4py is run on two logs:
  * ``firstPass``: the ADR-0027 first-pass traces our miner mines (rework collapsed). Like for like.
  * ``raw``: every status event as recorded. Shows what the rework collapse changes.
On each it computes the DFG with our frequency filter, the top variant, and token-based replay
fitness of our kept graph (converted to a Petri net), plus heuristics- and inductive-miner models
for reference. Output is deterministic JSON (floats rounded to 4 places).
"""

from __future__ import annotations

import argparse
import contextlib
import io
import json
import os
import sys
from pathlib import Path
from typing import Any

import pandas as pd

os.environ["PM4PY_SHOW_PROGRESS_BAR"] = "false"  # read by pm4py at import
with contextlib.redirect_stdout(io.StringIO()), contextlib.redirect_stderr(io.StringIO()):  # licence banner on import
    import pm4py
    from pm4py.objects.conversion.dfg import converter as dfg_converter

START, END = "start", "end"
Edge = tuple[str, str]


def r4(x: float) -> float:
    return round(float(x), 4)


def frame(rows: list[tuple[str, str, int]]) -> pd.DataFrame:
    df = pd.DataFrame(rows, columns=["case_id", "activity", "ts"])
    df["timestamp"] = pd.to_datetime(df["ts"], unit="ms", utc=True)
    return pm4py.format_dataframe(df, case_id="case_id", activity_key="activity", timestamp_key="timestamp")


def raw_log(path: Path) -> pd.DataFrame:
    ev = pd.read_csv(path, dtype={"case_id": str, "change_id": str, "activity": str})
    # The same total order our history module uses: time, then the changelog ID (creation first).
    ev["order"] = ev["change_id"].map(lambda c: -1 if c == "created" else int(c))
    ev = ev.sort_values(["case_id", "timestamp", "order"], kind="stable")
    return frame(list(zip(ev["case_id"], ev["activity"], ev["timestamp"])))


def first_pass_log(ours: dict[str, Any]) -> pd.DataFrame:
    # Synthetic, strictly increasing timestamps: only the order of a first-pass trace matters.
    return frame([(c["case"], a, i * 1000) for c in ours["firstPass"] for i, a in enumerate(c["trace"])])


def pm4py_dfg(df: pd.DataFrame) -> dict[Edge, int]:
    dfg, starts, ends = pm4py.discover_dfg(df)
    edges: dict[Edge, int] = {(a, b): int(n) for (a, b), n in dfg.items()}
    edges.update({(START, a): int(n) for a, n in starts.items()})
    edges.update({(a, END): int(n) for a, n in ends.items()})
    return edges


def frequency_filter(edges: dict[Edge, int], theta: float) -> set[Edge]:
    """ADR-0007's rule on pm4py's weights: keep an edge seen ≥ max(2, θ × the source's outgoing)."""
    out: dict[str, int] = {}
    for (a, _), n in edges.items():
        out[a] = out.get(a, 0) + n
    return {e for e, n in edges.items() if n >= max(2, theta * out[e[0]])}


def reachable_only(edges: set[Edge]) -> set[Edge]:
    """ADR-0007 amendment: keep only edges whose source is reachable from start over kept edges."""
    seen, frontier = {START}, [START]
    while frontier:
        node = frontier.pop()
        for a, b in edges:
            if a == node and b not in seen:
                seen.add(b)
                frontier.append(b)
    return {e for e in edges if e[0] in seen}


def compare(ours: set[Edge], theirs: set[Edge]) -> dict[str, Any]:
    both = ours & theirs
    return {
        "ourEdges": len(ours),
        "pm4pyEdges": len(theirs),
        "common": len(both),
        "precision": r4(len(both) / len(ours)) if ours else None,
        "recall": r4(len(both) / len(theirs)) if theirs else None,
        "jaccard": r4(len(both) / len(ours | theirs)) if ours | theirs else None,
        "onlyOurs": sorted(f"{a} -> {b}" for a, b in ours - theirs),
        "onlyPm4py": sorted(f"{a} -> {b}" for a, b in theirs - ours),
    }


def edit_distance(a: list[str], b: list[str]) -> int:
    prev = list(range(len(b) + 1))
    for i, x in enumerate(a, 1):
        cur = [i]
        for j, y in enumerate(b, 1):
            cur.append(min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (x != y)))
        prev = cur
    return prev[-1]


def top_variant(df: pd.DataFrame) -> dict[str, Any]:
    variants = pm4py.get_variants(df)
    counts = {tuple(v): (n if isinstance(n, int) else len(n)) for v, n in variants.items()}
    trace, n = sorted(counts.items(), key=lambda kv: (-kv[1], list(kv[0])))[0]
    return {"trace": list(trace), "cases": n}


def replay(df: pd.DataFrame, net: Any, im: Any, fm: Any) -> dict[str, float]:
    f = pm4py.fitness_token_based_replay(df, net, im, fm)
    return {"logFitness": r4(f["log_fitness"]), "fittingTraces": r4(f["perc_fit_traces"] / 100)}


def our_net(ours: dict[str, Any]) -> tuple[Any, Any, Any]:
    """Our kept directly-follows graph (spine plus branches) as a Petri net, via pm4py's converter."""
    dfg = {(e["from"], e["to"]): e["cases"] for e in ours["edges"] if e["from"] != START and e["to"] != END}
    starts = {e["to"]: e["cases"] for e in ours["edges"] if e["from"] == START}
    ends = {e["from"]: e["cases"] for e in ours["edges"] if e["to"] == END}
    return dfg_converter.apply(
        dfg,
        variant=dfg_converter.Variants.VERSION_TO_PETRI_NET_ACTIVITY_DEFINES_PLACE,
        parameters={"start_activities": starts, "end_activities": ends},
    )


def model_summary(net: Any, df: pd.DataFrame, im: Any, fm: Any) -> dict[str, Any]:
    labelled = sum(1 for t in net.transitions if t.label is not None)
    return {"places": len(net.places), "transitions": labelled, "silentTransitions": len(net.transitions) - labelled, **replay(df, net, im, fm)}


def side(df: pd.DataFrame, ours: dict[str, Any], ours_edges: set[Edge], net: tuple[Any, Any, Any]) -> dict[str, Any]:
    frequent = frequency_filter(pm4py_dfg(df), ours["theta"])
    kept = reachable_only(frequent)
    top = top_variant(df)
    hm = pm4py.discover_petri_net_heuristics(df)
    im = pm4py.discover_petri_net_inductive(df)
    return {
        "cases": int(df["case:concept:name"].nunique()),
        "events": int(len(df)),
        "activities": int(df["concept:name"].nunique()),
        "edges": compare(ours_edges, kept),
        "edgesFrequencyOnly": compare(ours_edges, frequent),
        "topVariant": {**top, "equalsSpine": top["trace"] == ours["spine"], "editDistance": edit_distance(ours["spine"], top["trace"])},
        "fitnessOurGraph": replay(df, *net),
        "reference": {"heuristicsMiner": model_summary(hm[0], df, hm[1], hm[2]), "inductiveMiner": model_summary(im[0], df, im[1], im[2])},
    }


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--log", required=True, type=Path)
    ap.add_argument("--ours", required=True, type=Path)
    ap.add_argument("--out", required=True, type=Path)
    args = ap.parse_args()

    ours = json.loads(args.ours.read_text())
    if ours["kind"] != "mined":
        print(f"crosscheck: our miner returned {ours['kind']}; nothing to compare", file=sys.stderr)
        return 1
    dataset_file = args.log.parent / "dataset.json"
    dataset = json.loads(dataset_file.read_text()) if dataset_file.exists() else None
    ours_edges = {(e["from"], e["to"]) for e in ours["edges"]}
    net = our_net(ours)
    result = {
        "dataset": dataset,
        "versions": {"pm4py": pm4py.__version__, "pandas": pd.__version__},
        "filter": {"rule": "keep edge if weight >= max(2, theta x source outgoing weight), then only edges whose source is reachable from start over kept edges (ADR-0007 amendment)", "theta": ours["theta"]},
        "fitnessMethod": "pm4py token-based replay of our kept directly-follows graph (spine + branches), "
        "converted to a Petri net with pm4py's DFG converter (activity-defines-place)",
        "ours": {
            "N": ours["N"],
            "spine": ours["spine"],
            "branchActivities": ours["branchActivities"],
            "keptEdges": len(ours["edges"]),
            "droppedEdges": len(ours["filteredEdges"]),
            "reworkLoops": ours["reworkLoops"],
        },
        "firstPass": side(first_pass_log(ours), ours, ours_edges, net),
        "raw": side(raw_log(args.log), ours, ours_edges, net),
    }
    args.out.parent.mkdir(parents=True, exist_ok=True)
    args.out.write_text(json.dumps(result, indent=2, sort_keys=True) + "\n")
    print(f"crosscheck: wrote {args.out}", file=sys.stderr)
    return 0


if __name__ == "__main__":
    sys.exit(main())
