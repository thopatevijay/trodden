# Cross-check against pm4py on a public Jira dataset (M3-10)

**Scope of every number below:** one public Jira dataset (Apache ARROW, issue type Bug, 621 resolved
issues, 5 statuses), one issue type, θ = 0.05. These numbers say nothing about other projects or
work types. Machine-readable results: [`pm4py-crosscheck.json`](pm4py-crosscheck.json).

## Why

Accuracy measured on our own sample is circular, because the sample is generated from the same
ground truth we score against (ADR-0014). This check runs our miner (`src/domain/mining`, M2-01)
and [pm4py](https://pm4py.fit.fraunhofer.de/), the standard open-source process-mining library, on
the same real event log, and reports where they agree and where they differ.

## Dataset

| | |
|---|---|
| Source | Apache Software Foundation public Jira, `https://issues.apache.org/jira`, REST API v2, anonymous read. This is the ticket's fallback: the preferred MSR 2022 dataset (Montgomery et al.) ships as a multi-GB MongoDB dump, which was impractical for this check |
| Project / issue type | `ARROW` (project ID 12319525) / `Bug` (issue type ID 1) |
| Filter (JQL) | `project = ARROW AND issuetype = Bug AND resolution is not EMPTY AND resolved >= "2021-01-01" AND resolved < "2021-07-01" ORDER BY key ASC` |
| Date pulled | 2026-12-12 |
| Cases | **621** resolved issues, 1,382 status events (creation included), event times 2017-08-20 to 2022-08-27 |
| Activities | 5 status IDs: 1 Open, 3 In Progress, 4 Reopened, 5 Resolved, 6 Closed (names for reading only; the log uses IDs, ADR-0024) |
| Licence | Content on the ASF Jira is contributed to the ASF under the Apache License 2.0. The check uses only issue IDs, status IDs and timestamps: no text and no people. The data is downloaded to gitignored `offline/data/` and never committed or redistributed |
| Stability | ARROW's Jira is archived read-only (the project moved to GitHub Issues), so the set is frozen. A fresh download on 2026-12-12 produced a byte-identical `events.csv` |

This passes the ADR-0014 claim boundary: ≥ 300 resolved issues of one issue type, with ≥ 3 distinct
statuses.

## Method

1. **Event log** (`offline/pm4py/build_log.py`). Case = issue ID, activity = `status:<statusId>`,
   timestamp in epoch ms. Creation is a synthetic event carrying the initial status, as the collect
   consumer does (M2-03). There is no team field (`teamFieldId = null`).
2. **Our side** (`scripts/offline/mine-csv.mjs`). The log goes through `buildCase` (M1-02) and then
   `mine()` (M2-01) with default options: θ = 0.05, flip window 10 min. The script prints the kept and
   dropped edges, the spine, the variants and each case's first-pass trace (the ADR-0027 rework
   collapse).
3. **pm4py side** (`offline/pm4py/crosscheck.py`, pm4py 2.7.23.16, pandas 3.1.2, Python 3.15.2). It runs
   on two logs:
   - **first-pass**: our ADR-0027 first-pass traces. This is like for like, as the M2-01 handoff
     requires.
   - **raw**: every status event as recorded. This shows what the rework collapse changes.

   On each log it computes:
   - `pm4py.discover_dfg`, with start and end as edges, filtered by **our rule**: keep an edge seen
     ≥ max(2, θ × the source's outgoing weight), then keep only edges whose source is reachable from
     start over kept edges (the ADR-0007 amendment, BL-01). pm4py weights are occurrences. On the
     first-pass log an edge occurs at most once per case, so occurrences = distinct cases, as in our
     miner. The JSON also reports the comparison against the frequency step alone
     (`edgesFrequencyOnly`).
   - the most frequent variant (`pm4py.get_variants`)
   - **fitness**: token-based replay (`pm4py.fitness_token_based_replay`) of **our kept graph**
     (spine plus branches), converted to a Petri net with pm4py's DFG converter (activity-defines-place)
   - heuristics-miner and inductive-miner Petri nets, and their replay fitness, for reference only

## Results

| Metric | first-pass log (like for like) | raw log |
|---|---|---|
| Our kept edges / pm4py filtered edges / common | 8 / 8 / 8 | 8 / 8 / 7 |
| Edge **precision** (ours ∩ pm4py / ours) | **1.0** | 0.875 |
| Edge **recall** (ours ∩ pm4py / pm4py) | **1.0** | 0.875 |
| Edge **Jaccard** | **1.0** | 0.7778 |
| Edge Jaccard against pm4py's frequency step alone (no reachability step) | 0.7273 | 0.6364 |
| pm4py top variant | Open → Resolved (310 cases) | Open → Resolved (308 cases) |
| Our spine | Open → Resolved | Open → Resolved |
| Spine = top variant; edit distance | **yes; 0** | yes; 0 |
| Replay fitness of our graph (log fitness) | **0.9907** | 0.9847 |
| Traces that fit our graph completely | 0.9614 | 0.9356 |
| Reference: inductive miner (log fitness / fitting traces) | 1.0 / 1.0 | 1.0 / 1.0 |
| Reference: heuristics miner (log fitness / fitting traces) | 0.9159 / 0.6248 | 0.9214 / 0.6264 |

Our miner kept 8 edges and dropped 6: 3 under the frequency threshold and 3 out of Reopened,
which no kept edge reaches. It found spine Open → Resolved (`status:1` → `status:5`),
branch activities In Progress and Closed, and two rework loops: In Progress → Open (5 cases) and
Reopened → Resolved (5 cases).

## Where we differ, and why

- **First-pass log: no differences.** pm4py's DFG and our directly-follows graph keep exactly the
  same 8 edges under the same filter, and our spine is pm4py's most frequent variant. This verifies
  our graph construction, edge counting, frequency filter and spine choice against an independent
  implementation. It does not verify the rework collapse itself, because both sides read the same
  collapsed traces.
- **Raw log: 2 edges differ, both from the rework collapse (ADR-0027).**
  - `In Progress → Open` is only in pm4py. Work that was started and then put back is, for us, a
    rework loop on the earlier step (5 cases), not a step in the procedure.
  - `In Progress → Closed` is only ours. After the loop above is collapsed, those cases continue from
    In Progress straight to Closed.
- **Fitness.** Our graph gets a log fitness of 0.9907 on the first-pass log. The shortfall comes
  from the 3 edges the filter dropped: Resolved → Closed (19 cases), Resolved → Reopened (8) and
  Closed → Reopened (2). 29 first-pass traces use at least one of them. pm4py counts 24 traces as not
  fitting (0.9614 fit), because the Petri net its DFG converter builds is slightly more permissive
  than the graph itself. Dropping rare edges is the point of the filter, so fitness below 1.0 is
  expected. The inductive miner reaches 1.0 because it guarantees fitness, at the cost of a more
  permissive model (6 silent transitions).
- **Unreachable edges (fixed).** The first version of this check found that our miner kept
  Reopened's out-edges (to Resolved, Closed and end) even though both edges into Reopened had been
  dropped, so they hung off a node no path reaches. ADR-0007 now drops such edges after the
  frequency step (BL-01). pm4py's DFG has no such step, which is why the frequency-only Jaccard is
  lower. Fitness did not change, because no complete path ever used those edges.

## Limitations

- One dataset, one project, one issue type. ARROW's Bug process is simple: mostly Open → Resolved
  or Open → Closed, at about 2.2 events per case. Multiple datasets are on the backlog.
- There is no team field, so team attribution is not checked.
- The first-pass comparison shares the collapse with our side, so it cannot catch a collapse bug.
  The raw comparison shows the collapse's effect but does not score it.
- θ = 0.05 only (our default). The edge sets at θ = 0.10 are not reported.

## Reproduce

From the repo root, with Node ≥ 24.22.1, Python 3 with venv, and `jq`:

```bash
python3 -m venv "$TMPDIR/pm4py-venv"
"$TMPDIR/pm4py-venv/bin/pip" install -q -r offline/pm4py/requirements.txt
"$TMPDIR/pm4py-venv/bin/python" -I offline/pm4py/build_log.py --out offline/out/events.csv
node scripts/offline/mine-csv.mjs offline/out/events.csv > offline/out/ours.json
"$TMPDIR/pm4py-venv/bin/python" -I offline/pm4py/crosscheck.py --log offline/out/events.csv --ours offline/out/ours.json --out "$TMPDIR/crosscheck.json"
diff <(jq -S . "$TMPDIR/crosscheck.json") <(jq -S . docs/evidence/pm4py-crosscheck.json)
```

An empty `diff` means the numbers reproduce. pm4py is AGPL-3.0 and runs only in this offline venv.
It is never bundled with the app, imported from `src/` or `static/`, or listed in `package.json`.
