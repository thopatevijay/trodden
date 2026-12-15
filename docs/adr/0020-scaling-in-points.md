# 0020. Scaling is modelled in Jira points

Status: accepted (2026-12-12, /kickoff Approval 2); amended 2026-12-15 with M3-11's measured points: apply for the per-tenant tier before launch (see Measured (M3-11))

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


## Measured (M3-11), 2026-12-14

Evidence: [`docs/evidence/points-load-test.json`](../evidence/points-load-test.json) and [`points-load-test.md`](../evidence/points-load-test.md).
- **Run:** one dev site, app 11.61.0 (development), 2026-12-14 16:59 UTC to 2026-12-15 04:56 UTC. Every Jira call of the measured flows logged one `jira_call` line.
- **Points are derived:** the documented formula (1 per call + 1 per returned object + 2 per user object) applied to the objects each call actually returned. "With authors" also counts the user objects embedded in histories and comments. It is the headline.
- **Points header:** Jira sent none of `Beta-RateLimit*` or `RateLimit-Reason`. Every app response's `ratelimit-policy` did carry `q=65000`, so Jira now appears to advertise the hourly points quota. The remaining value was not captured (BL-01 7723258913).
- `node scripts/load/points-report.mjs --check docs/evidence/points-load-test.json docs/adr/0020-scaling-in-points.md` recomputes the tables below from the JSON.

| Flow | Jira calls | Objects | Points, lean | Points, with authors |
|---|---|---|---|---|
| Discovery, 50 sample cases | 55 | 661 | 716 | 1,266 |
| Discovery, 500 load cases, suggestions off | 9 | 2,625 | 2,634 | 6,190 |
| Discovery, 500 load cases, suggestions on | 59 | 2,625 | 2,684 | 6,240 |
| One conformance check | 3 | 5 | 8 | 14 |
| Reconciler pass, 0 missing checks | 7 | 550 | 557 | 557 |
| Reconciler pass, after 20 more items resolved | 7 | 550 | 557 | 557 |
| One agent read (with the permission call) | 5 | 350 | 355 | 357 |

| Per site per day | lean | with authors |
|---|---|---|
| Discovery (re-discovery of each procedure monthly) | 1,789 | 4,160 |
| Conformance checks | 1,920 | 3,360 |
| Reconciler passes | 89,120 | 89,120 |
| Agent reads | 355,000 | 357,000 |
| **Total points per site per day** | 447,829 | 453,640 |
| Sites inside 65,000 points per hour, even spread | 3 | 3 |
| Sites inside 65,000 points per hour, 5× peak hour | 0 | 0 |
| Active sites at which the per-tenant tier is needed | 0 | 0 |

| Timing | Measured | SLO |
|---|---|---|
| Discovery wall time, 50 cases | 7.1 s | n/a |
| Discovery wall time, 500 cases | 9.2 s | ≤ 300 s |
| Resolve to verdict | 3.7 s | ≤ 120 s |

**What drives the total** (all measured, per call):
- **Agent read:** 345 of its 355 lean points are one call. `GET /rest/api/3/field` returns every field on the site (344) to name the fields of a branch rule (BL-01 7707285373).
- **Reconciler pass:** each pass re-reads every issue resolved since approval, up to 500 per procedure, because the search starts at approval minus 24 h and filters client-side. The measured pass read 550 issues across 3 procedures, 500 of them TRODLOAD's (BL-01 7723258325).
- **Discovery:** 500 cases cost 2,634 points lean and 6,190 with authors in 9 calls (`changelog/bulkfetch` histories dominate). Comment sampling (M3-08) adds 50 calls and 50 points when the sampled cases have no comments.
- **Conformance check:** 3 calls, 8 points lean and 14 with authors.
- **Reconciler after 20 more resolved:** the pass after 21 more TRODLOAD items were resolved since approval read the same 550 objects (557 points). TRODLOAD's search is capped at the 500 newest, so new resolutions replace older ones in the page rather than adding to it. The trigger had already checked all 21, so the pass enqueued 0.

**Per-site load:** architecture §1: ≤ 20 procedures re-discovered monthly, 240 resolved items checked per day (M0-03's "medium"), 24 reconciler passes, and ≤ 1,000 agent reads per day. Under 65,000 points per hour app-wide, at that load the shared budget covers **3 active sites** at an even spread. At a 5× peak hour it covers none. So the per-tenant points tier is needed **before the first site reaches the §1 agent-read load**, not at "about 500" (or M0-03's "about 50") sites.

**Correction to the decision above:** the trigger for applying for the per-tenant tier is now "before launch", not "before about 500 active sites". The two fixes above (named field lookups, reconciler high-water mark) are the levers. Their effect is to be measured with the same report, not assumed.
- **Cross-tenant figures:** arithmetic from one dev site, not a multi-site measurement.
- **SLOs:** both pass. Discovery of 500 cases took 9.2 s (≤ 5 min). Resolve to verdict took 3.7 s (≤ 2 min; slowest of the 21 checks: 4.1 s).
