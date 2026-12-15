---
title: "M3-11 · Points and load test proving the scaling numbers; ADR-0020 rewritten with measured points arithmetic"
milestone: "M3 · Watch & Trust"
labels: ["recon", "infra"]
blocked_by: ["M2-03"]
estimate: "3h"
resources: ["DEV_SITE"]
needs: ["P-01", "P-02", "P-05", "P-10", "P-11", "P-12", "P-13"]
---

## Context

The binding shared limit is Jira's points budget: 65,000 points per hour per app, across all tenants,
counting returned objects as well as calls ([ADR-0020](../../docs/adr/0020-scaling-in-points.md),
architecture §11). ADR-0020 says the scaling claim is
published **only with measured numbers**, and the engineering standards want "the scaling story as
arithmetic, not adjectives".

M0-03 measured single calls. This ticket measures the real flows end to end on the dev site, checks
the latency SLOs (discovery of 500 cases ≤ 5 min; drift verdict ≤ 2 min), and rewrites ADR-0020 and
architecture §11 with the arithmetic. This serves Technological Implementation and Potential Impact.

## Scope

**Instrumentation.** The Jira adapter logs, per outbound call, a JSON line with the `runId`, the
endpoint class, the returned object count, and the points reported by the rate-limit response headers
(the header names recorded in M0-03). No issue text. If M0-03 found no points header, compute points
with the cost table M0-03 recorded, and say so.

**Load project**
- `scripts/load/seed-load-project.mjs` uses Jira REST with basic auth from `FORGE_EMAIL` and
  `FORGE_API_TOKEN` against `FORGE_DEV_SITE`. It never prints them.
- It creates a tagged load project (key `TRODLOAD`, or the next free one) with **500 resolved cases**
  from M2-04's ground truth with noise. The seeding is resumable by seed index.
- `--remove` deletes it.
- It runs only against `FORGE_DEV_SITE`.

**Flows measured** (from the logs, via `forge logs -e development`, parsed by
`scripts/load/points-report.mjs`):
1. Discovery on 50 sample cases
2. Discovery on 500 load cases, with suggestions off and then on (M3-08's ≤ 50 sampled comments, if
   landed)
3. One conformance check (M3-03)
4. A reconciler pass with 0 and with 20 missing checks
5. One agent read (action / MCP), with the permission call

**Arithmetic**, written to `docs/evidence/points-load-test.json`:
- points per flow
- points per site per day, at the architecture §1 load (≤ 20 procedures, monthly re-discovery,
  conformance on resolved items at a stated rate per day, ≤ 1,000 agent reads)
- sites supported under 65,000 points per hour, at an even spread and at a 5× peak hour
- the active-site count at which the per-tenant tier application is needed (it confirms or corrects
  "about 500")

**Timings.** The discovery wall time for 50 and 500 cases, against the 5 min SLO, and the
resolve-to-verdict time, against the 2 min SLO.

**Updates**
- `docs/adr/0020-scaling-in-points.md`: add a "Measured (date)" section with the table and the
  arithmetic, with the status line amended.
- `docs/architecture.md` §11: replace the placeholder sentence with the measured numbers.
- `docs/evidence/points-load-test.md`: method, numbers, limitations.

## Out of scope

- Applying for a per-tenant points tier (an owner action, later)
- Multi-site load (one dev site exists): the cross-tenant figure is arithmetic from per-site
  measurements, labelled as such
- Optimising flows. If a flow misses its SLO or budget, log it to BL-01 with its owner ticket.

## Acceptance Criteria

- [ ] The adapter logs points per call (unit test on a recorded response with the M0-03 headers). No
      issue text is in the log line (test)
- [ ] `seed-load-project.mjs` creates 500 resolved cases on the dev site, resumes after an
      interruption without duplicates, and `--remove` cleans up. It never prints credentials (canary
      test: run with a fake token value and grep the output)
- [ ] `docs/evidence/points-load-test.json` has the points for all five flows and both discovery
      timings, from a real dev-site run, with the date and app version
- [ ] ADR-0020 has a "Measured" section whose arithmetic reproduces from the JSON
      (`points-report.mjs --check` recomputes and matches)
- [ ] Architecture §11 states the measured sites-per-hour figure, with no unmeasured adjectives
- [ ] The load project is removed at the end. The sample project is untouched.

## Deliverables

- the points logging in `src/adapters/jira/`
- `scripts/load/{seed-load-project,points-report}.mjs`
- `docs/evidence/points-load-test.{md,json}`
- the `docs/adr/0020-scaling-in-points.md` update and the `docs/architecture.md` §11 update

## Validation Gate

```bash
set -euo pipefail
python3 scripts/check-prereqs.py --ticket M3-11
npx vitest run src/adapters/jira
npm run typecheck
npm run lint
forge deploy -e development --non-interactive
forge install --upgrade --site "$FORGE_DEV_SITE" --product jira -e development --non-interactive
node scripts/load/seed-load-project.mjs --count 500
# (run discoveries and flows through the UI / action, then:)
forge logs -e development --since 1h -n 2000 > "$TMPDIR/m3-11-logs.txt"   # -n: the CLI default is 20 lines (BL-01 7688644898)
node scripts/load/points-report.mjs "$TMPDIR/m3-11-logs.txt" --out docs/evidence/points-load-test.json
node scripts/load/points-report.mjs --check docs/evidence/points-load-test.json docs/adr/0020-scaling-in-points.md
grep -n 'Measured' docs/adr/0020-scaling-in-points.md
! FORGE_API_TOKEN=canary-value-123 node scripts/load/seed-load-project.mjs --dry-run 2>&1 | grep -q canary-value-123
node scripts/load/seed-load-project.mjs --remove
./scripts/landing-checks.sh --fast
```

## Handoff

- **M4-02** (README scaling section) and **M4-04** quote the measured numbers.
- **M3-GATE** checks that ADR-0020 has the measured section.
- Any SLO miss goes to BL-01 with its owner ticket (M2-03 or M3-03).
