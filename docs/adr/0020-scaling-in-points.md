# 0020. Scaling is modelled in Jira points

Status: accepted (2026-12-12, /kickoff Approval 2)

## Context

Since 2 March 2026, Jira rate-limits apps to 65k points per hour across all tenants. Points include returned objects, not just calls.

## Decision

M0-03 measures the points cost of `search/jql` and `changelog/bulkfetch` on real data. This ADR is then updated with the arithmetic. Controls: a discovery lease, minimal `fieldIds`, comments only when suggestions are enabled (sampled ≤ 50), batched conformance fetches, and an application for a per-tenant tier before about 500 active sites.

## Alternatives rejected

Counting calls.

## Consequences

The scaling claim is published only with measured numbers.

## Measured (M0-03), 2026-12-12

Evidence: [`docs/evidence/jira-points.md`](../evidence/jira-points.md), fixtures in `fixtures/jira/`.

- **Derived, not observed.** No response header reports points. Jira returns only the burst limiter (`ratelimit-policy: "jira-burst-based";q=50–200;w=1`, `x-ratelimit-limit` 200–400). The cost is the documented formula (1 per call + 1 per object, 2 per user object) applied to measured object counts.
- Densities: 5.7 status histories per issue, 10.7 with the team field; `search/jql` caps pages at 100; `changelog/bulkfetch` pages by histories (≥ 672 per page by default).
- **Per discovery** (status + team, comments sampled ≤ 50), lean / counting history authors: N = 30: 396 / 1,062 points; N = 100: 1,244 / 3,424; N = 500: 5,934 / 16,674.
- **Per conformance check:** 13.7 / 35.1 points. Histories dominate; batching saves only the per-call point.
- **Inside 65,000 points per hour, app-wide:** 4,744 / 1,851 checks, or 52 / 18 discoveries of N = 100.
- **Correction:** "about 500 sites" holds only for light use (2 checks per hour per site, one N = 100 discovery a day) under the lean reading (820 sites; 305 counting authors). At medium use (10 checks per hour, one N = 500 discovery a day) it is 169 / 62 sites. **Apply for the per-tenant tier before about 50 active sites**; M3-11 proves the numbers under load.


## Measured (M3-11): pending live measurement

No M3-11 numbers yet. The per-call instrumentation (`jira_call` log lines, `src/adapters/jira/points.ts`), the load project seeder and the report are in place ([`docs/evidence/points-load-test.md`](../evidence/points-load-test.md)). The live dev-site run replaces this section with "Measured (M3-11), <date>": the tables printed by `scripts/load/points-report.mjs`, which `points-report.mjs --check` verifies against `docs/evidence/points-load-test.json`. The status line is amended then. Until then the M0-03 derived figures above are the only points numbers.
