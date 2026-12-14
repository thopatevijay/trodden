# Points and load test (M3-11)

**Status: method and tooling landed; the numbers are pending the live dev-site run.** Nothing below is
a measurement yet. `docs/evidence/points-load-test.json` is written by the live run only, and ADR-0020's
"Measured (M3-11)" section and architecture §11 quote it then. Until then, the only points figures are
M0-03's derived single-call costs (`docs/evidence/jira-points.md`).

## What is measured

The binding shared limit is Jira's points budget: **65,000 points per hour per app, across all
tenants** (ADR-0020). This test measures the real flows end to end on the one dev site:

| Flow | Run on the dev site | Log key |
|---|---|---|
| Discovery, 50 sample cases | discovery on the sample work type (M2-04) | `discovery50` |
| Discovery, 500 load cases, suggestions off / on | discovery on the `TRODLOAD` work type, twice | `discovery500Off`, `discovery500On` |
| One conformance check (M3-03) | resolve one approved-procedure issue | `conformance` |
| Reconciler pass, 0 and 20 missing checks | the hourly trigger, before and after 20 issues resolve with checks withheld | `reconciler0`, `reconciler20` |
| One agent read, with its permission call | `get-approved-procedure` (Rovo action or MCP tool) on a work type | `agentRead` |

Timings: discovery wall time (run created to drafted) for 50 and 500 cases against the 5 min SLO, and
resolve to verdict against the 2 min SLO (architecture §1).

## Method

**Instrumentation** (`src/adapters/jira/points.ts`). Every outbound Jira call of these flows goes
through a metered transport that writes one allow-listed log line (`src/adapters/log`):

```json
{"ts":"…","level":"info","event":"jira_call","runId":"<discovery runId | chk-… | rec-… | agt-…>",
 "flow":"discovery|conformance|reconciler|agent","endpoint":"search|changelog_bulk|issue|permissions_check|…",
 "httpStatus":200,"objects":342,"users":0,"authors":342,"points":343,"pointsAuthors":1027,
 "pointsSource":"derived","pointsHeader":false,"burstRemaining":199,"burstQuota":100,"ms":172}
```

- **Points are derived, not observed.** M0-03 found no header reporting points on 983 responses, so
  `points` applies the documented formula (1 per call + 1 per returned object + 2 per user object) to
  the objects actually returned. `pointsAuthors` also counts every embedded user object (history and
  comment authors) at 2 points: the conservative reading, and the headline.
- `pointsHeader` turns `true` if Jira ever sends `Beta-RateLimit-Policy`, `Beta-RateLimit` or
  `RateLimit-Reason`; the report then marks `pointsSource: "header-seen"` for a follow-up.
- The line carries no issue text, no path query, no account ID and no names. Unit test:
  `src/adapters/jira/points.test.ts` replays the M0-03 recordings and checks that no recorded string reaches the line.
- Retries count: `jiraClient` wraps the metered transport, so a 5xx retry is its own line.
- Discovery's `label` line carries `wallMs` (run created to drafted); the conformance line carries
  `lagMs` (issue resolved to verdict written) and its `runId`; the reconciler's line carries its `runId`.

**Load project** (`scripts/load/seed-load-project.mjs`, logic in `scripts/load/lib/seed.ts`).
- It creates `TRODLOAD` (or the next free `TRODLOAD2…9`) with the sample's work type, screens and workflow scheme.
- It seeds 500 resolved cases: case *i* is M2-04 ground-truth case *i* mod 50. 10% of cases get one
  seeded noise edit (skip a middle step, swap two adjacent steps, or one more rework loop). With seed 20261214: 447 clean,
  23 skip, 13 reorder, 17 rework; 1,778 transitions.
- Resumable: each issue is created with its label and its `trodden.load` property in one call. A rerun
  skips complete cases, finishes an interrupted case from its changelog, and creates only the missing ones.
- `--remove` deletes only projects named `Trodden load test (KEY)` that carry `trodden.load` and not the
  sample's `trodden.sample`. The sample project itself is never modified: the load project only
  *uses* the sample's workflow scheme and screen scheme.
- It runs only against `FORGE_DEV_SITE` (an `*.atlassian.net` host; no flag can point it elsewhere).
  It reads `FORGE_EMAIL` and `FORGE_API_TOKEN` from the environment and never prints them: every line
  goes through a redactor, and errors carry the method, path and status only. Canary tests are in
  `scripts/load/lib/seed.test.ts` and in the ticket's validation gate.
- The seeder calls Jira as the owner over basic auth, not as the app, so seeding spends none of the app's points.

**Report** (`scripts/load/points-report.mjs`, logic in `scripts/load/lib/report.ts`). It reads
`forge logs` output and totals points per run by `runId`. It assigns runs to flows by shape: discovery by its
`collect` case count and whether it fetched comments, the reconciler by `enqueued`, and the agent read
by its permission call. `--label <flow>=<runId>` overrides a pick. It writes the JSON only when every
flow and both discovery timings are present, and prints the ADR tables. `--check` recomputes the
arithmetic from the JSON's flows and assumptions and requires every table line, verbatim, in the
ADR's dated "Measured" section.

## Arithmetic (definitions)

Per site per day, at the architecture §1 load, in both readings:

| Term | Formula | Assumption |
|---|---|---|
| Discovery | procedures × re-discoveries per month ÷ 30 × points(discovery, 500 cases; suggestions on if measured) | 20 procedures, monthly |
| Conformance | checks per day × points(one check) | 240 checks per day (M0-03's "medium", 10 per hour); `--checks-per-day` to change |
| Reconciler | 24 passes × procedures × points(0-missing pass) ÷ procedures in the measured pass | hourly |
| Agent reads | reads per day × points(one read) | 1,000 per day |
| Sites, even spread | ⌊65,000 ÷ (per site per day ÷ 24)⌋ | |
| Sites, peak hour | ⌊65,000 ÷ (per site per day ÷ 24 × 5)⌋ | a 5× peak hour |
| Per-tenant tier needed at | the peak-hour figure | confirms or corrects "about 500" |

## Numbers

Pending live measurement. See the live steps in the M3-11 PR. The JSON, the ADR-0020 "Measured
(M3-11), <date>" section and architecture §11 are written together from one run.

## Limitations

- Derived points: if Jira counts objects differently (nested fields, per-page minimums), the real cost differs; the two readings bracket it.
- One dev site: cross-tenant figures are arithmetic from per-site measurements, labelled as such.
- Load data is seeded through the API in minutes, so the 500 cases' timestamps are seed-time (no durations are read from them).
- Suggestions on vs off differ only once M3-08's comment sampling has landed; until then the report notes that no discovery fetched comments.
- Unused schemes the project template creates for `TRODLOAD` stay after `--remove` (Jira keeps unused schemes). They hold no data.
