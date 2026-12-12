<!-- OFFLINE ONLY. Part of the pm4py cross-check (M3-10). pm4py is AGPL-3.0: nothing under offline/
is ever bundled, imported from src/ or static/, or listed in package.json (ADR-0007, ADR-0019). -->
# Offline pm4py cross-check

An independent check of our miner (`src/domain/mining`) against the standard process-mining library,
[pm4py](https://pm4py.fit.fraunhofer.de/), on a real, public Jira dataset. The results and the
write-up are in [`docs/evidence/pm4py-crosscheck.md`](../../docs/evidence/pm4py-crosscheck.md).

**Licence boundary.** pm4py is AGPL-3.0. It runs only here, in a throwaway venv, and is never bundled:
`offline/` is outside the Forge app (`manifest.yml`), outside every npm workspace, and nothing in
`src/` or `static/` imports from it. The dataset is downloaded to `offline/data/` and the generated
log to `offline/out/`. Both are gitignored and never committed.

| File | What it does |
|---|---|
| `build_log.py` | Pulls the dataset from the ASF public Jira (stdlib only, cached in `offline/data/`) and writes `offline/out/events.csv`: case = issue ID, activity = `status:<statusId>`, timestamp in epoch ms |
| `../../scripts/offline/mine-csv.mjs` | Runs our `mine()` on `events.csv` and prints its edges, spine, variants and first-pass traces |
| `crosscheck.py` | Runs pm4py on the same log and writes the comparison JSON |
| `requirements.txt` | Pinned pm4py and pandas |

## Run it (from the repo root)

```bash
python3 -m venv "$TMPDIR/pm4py-venv"
"$TMPDIR/pm4py-venv/bin/pip" install -q -r offline/pm4py/requirements.txt
"$TMPDIR/pm4py-venv/bin/python" -I offline/pm4py/build_log.py --out offline/out/events.csv
node scripts/offline/mine-csv.mjs offline/out/events.csv > offline/out/ours.json
"$TMPDIR/pm4py-venv/bin/python" -I offline/pm4py/crosscheck.py --log offline/out/events.csv --ours offline/out/ours.json --out "$TMPDIR/crosscheck.json"
diff <(jq -S . "$TMPDIR/crosscheck.json") <(jq -S . docs/evidence/pm4py-crosscheck.json)
```

The first `build_log.py` run downloads 7 pages from `issues.apache.org`. Later runs read the cache.
