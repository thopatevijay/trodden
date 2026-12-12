---
title: "M3-10 · Offline cross-check against pm4py on a public Jira dataset; results in docs/evidence"
milestone: "M3 · Watch & Trust"
labels: ["eval", "docs"]
blocked_by: ["M2-01"]
estimate: "4h"
resources: []
needs: ["P-01", "P-04", "P-05"]
---

## Context

Accuracy measured on a sample generated from the same ground truth is circular
([ADR-0014](../../docs/adr/0014-evals.md)). An independent check on **real, public** Jira history
against the standard process-mining library gives judges a number they can trust. This serves
Technological Implementation and the claims discipline: every accuracy claim must be measured and
published in `docs/evidence/`.

pm4py is **AGPL**. Per [ADR-0019](../../docs/adr/0019-licence.md) and
[ADR-0007](../../docs/adr/0007-discovery-algorithm.md), it runs only offline, in a Python script that
is **never bundled**, never imported from `src/` or `static/`, and never listed in `package.json`.

## Scope

**Dataset**
- A public Jira dataset. Preferred: Montgomery et al., "An Alternative Issue Tracking Dataset of
  Public Jira Repositories" (MSR 2022), from its public archive.
- Fallback: one project of a public Jira instance (e.g. the Apache Software Foundation's), read
  through its public REST API.
- Record in the evidence: the exact source, licence, project, issue type, the JQL or filter, the date
  pulled, and the case count.
- Use ≥ 300 resolved issues of one issue type with ≥ 3 distinct statuses (the ADR-0014 claim boundary).
- Downloaded data goes under `$TMPDIR` or a gitignored `offline/data/`. It is never committed.

**Event log.** `offline/pm4py/build_log.py` converts changelogs to the same event-log shape our
history module builds: case = issue ID, activity = **status ID** (ADR-0024), timestamp. It writes
`offline/out/events.csv`.

**Our side.** `scripts/offline/mine-csv.mjs` runs `src/domain/mining` on `events.csv` and writes the
filtered directly-follows edges, the spine and the variants as JSON. It runs with Node 24's
type-stripping, or through a vitest file under `scripts/offline/` excluded from the CI pattern if
type-stripping can't load the domain.

**pm4py side.** `offline/pm4py/crosscheck.py`:
- Pinned in `offline/pm4py/requirements.txt` (pm4py and pandas, versions verified on PyPI on the
  day).
- Runs in a venv under `$TMPDIR`, with `python3 -I`.
- Computes, on the same log:
  - the pm4py DFG with the same frequency filter, max(2 cases, 5–10% of outgoing)
  - the most frequent variant
  - a heuristics-miner and an inductive-miner model, for reference
  - token-based replay fitness of our spine-plus-branches as a Petri net, if conversion is
    practical; otherwise fitness of our graph by replaying the log over its edges in our own code,
    stated plainly

**Comparison metrics**, written to `docs/evidence/pm4py-crosscheck.json`:
- edge-set Jaccard and precision/recall of our filtered edges vs pm4py's filtered DFG
- spine vs pm4py's top variant (equal or not, and the edit distance)
- the fitness number(s), with the method named
- the case and activity counts

**Write-up.** `docs/evidence/pm4py-crosscheck.md`: method, dataset, numbers, where we differ and why
(rework collapse, the spine choice), the limitations (one dataset, one issue type), and how to
reproduce it (commands). The numbers are quoted with their scope only, following the claims rules.

**Header.** Every file under `offline/pm4py/` starts with a header saying it is offline-only,
AGPL-licensed pm4py, never bundled.

## Out of scope

- Using pm4py results in the product
- Multiple datasets (backlog)
- Tuning our miner to match pm4py: differences are reported, not hidden

## Acceptance Criteria

- [ ] `offline/pm4py/crosscheck.py` and `scripts/offline/mine-csv.mjs` run end to end from the
      commands in the evidence file and reproduce `pm4py-crosscheck.json` (same numbers on re-run)
- [ ] `docs/evidence/pm4py-crosscheck.md` names the dataset source, licence, filter, date and case
      count, and reports edge P/R/Jaccard, the spine comparison and fitness with the method
- [ ] No pm4py anywhere shipped:
  - `grep -rn pm4py src static manifest.yml package.json package-lock.json` finds nothing
  - `offline/` is outside every Forge handler path and every npm workspace
- [ ] No dataset files are committed (`git ls-files offline/data offline/out` is empty;
      `.gitignore` covers them)
- [ ] `./scripts/landing-checks.sh` still passes: the Python files aren't linted as TS, and the CI
      time is unchanged

## Deliverables

- `offline/pm4py/{build_log.py,crosscheck.py,requirements.txt,README.md}`
- `scripts/offline/mine-csv.mjs`
- `.gitignore` entries for `offline/data/` and `offline/out/`
- `docs/evidence/pm4py-crosscheck.md`, `docs/evidence/pm4py-crosscheck.json`

## Validation Gate

```bash
set -euo pipefail
python3 -m venv "$TMPDIR/pm4py-venv"
"$TMPDIR/pm4py-venv/bin/pip" install -q -r offline/pm4py/requirements.txt
"$TMPDIR/pm4py-venv/bin/python" -I offline/pm4py/build_log.py --out offline/out/events.csv
node scripts/offline/mine-csv.mjs offline/out/events.csv > offline/out/ours.json
"$TMPDIR/pm4py-venv/bin/python" -I offline/pm4py/crosscheck.py --log offline/out/events.csv --ours offline/out/ours.json --out "$TMPDIR/crosscheck.json"
diff <(jq -S . "$TMPDIR/crosscheck.json") <(jq -S . docs/evidence/pm4py-crosscheck.json)
! grep -rn 'pm4py' src static manifest.yml package.json package-lock.json
test -z "$(git ls-files offline/data offline/out)"
./scripts/landing-checks.sh --fast
```

## Handoff

- **M4-02** (README) and **M4-04** (Devpost) quote these numbers with their scope.
- **M3-GATE** checks that the evidence exists.
- If the comparison shows a miner flaw, log it to BL-01 with the owner ticket M2-01.
