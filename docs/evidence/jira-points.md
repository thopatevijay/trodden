# Jira points cost of discovery and conformance (M0-03)

**Headline:** the points cost below is **derived, not observed**. Jira returned no header reporting
points used or remaining on any of 983 recorded responses. The cost is computed from the documented
formula, applied to object counts measured on real responses from the dev site on 2026-12-12. The
budget it is measured against is Jira's app-wide limit of **65,000 points per hour across all
tenants** (since 2 March 2026, ADR-0020).

## What was measured

| | |
|---|---|
| Site / date | the Rovo-enabled dev site, 2026-12-12 |
| App | throwaway `trodden-spike-jira` (`spikes/jira-rest/`), `development`; a web trigger (asApp) and a `jira:projectPage` (asUser) |
| Data | project `TRODJR` (company-managed kanban, issue type Task). **60 issues**, each moved through 4–7 transitions on the template workflow (Backlog → Selected for Development ⇄ In Progress → Done), 6 with a reopen (Done → In Progress → Done), 12 with 1–3 comments (24 in all), 30 unassigned from the lead (the template auto-assigns the lead), and a `TRODJR Team` select field set before every transition. 342 status histories and 300 Team histories in total |
| Fixtures | `fixtures/jira/` (31 files, see its README) |

## Rate-limit headers actually returned

Every response carried only burst headers: `ratelimit: "jira-burst-based";r=<remaining>;t=1`,
`ratelimit-policy: "jira-burst-based";q=<quota>;w=1`, `x-ratelimit-limit`, `x-ratelimit-remaining`.
The quota is per endpoint family, in a 1-second window:

| `ratelimit-policy` q | `x-ratelimit-limit` | Calls seen |
|---|---|---|
| 50 | 300 | 372 (issue edits: `PUT /issue/{key}`, `PUT …/assignee`) |
| 100 | 200 | 383 (POSTs: transitions, comments, `changelog/bulkfetch`, `permissions/check`, screen fields) |
| 100 | 350 | 103 (GETs: transitions list, project statuses, `search/jql`, `mypermissions`, screen tabs) |
| 150 | 400 | 122 (`GET /issue/{key}`, including the P9 burst) |
| 200 | 200 | 3 (`GET /issue/{key}/changelog`) |

There were no `Beta-RateLimit*`, `RateLimit-Reason` or points headers, so nothing reports the
hourly points budget. **P9:** 120 parallel `GET /issue/TRODJR-1` calls from one invocation finished
in 2.4 s with **no 429**; the lowest `x-ratelimit-remaining` was 279. Forge egress did not deliver
the burst inside 1 s, so a 429 at 120 req/s was not reached and its `Retry-After` headers are not
recorded.

## Page sizes (observed)

| Call | Observed |
|---|---|
| `GET /rest/api/3/search/jql` | honours `maxResults` 50 and 100. Asked for 5000, it returns **100** and a `nextPageToken` (site-wide query). Pages chain by `nextPageToken`; the last page has `isLast: true` and no token |
| `POST /rest/api/3/changelog/bulkfetch` | `maxResults` counts **change histories, not issues**. At 100: 4 pages (18, 19, 18 and 8 issues; 100, 100, 100 and 42 histories) chained by `nextPageToken`. Default and 10000: all 60 issues and up to **672 histories in one page**, no token. The real default cap was not reached |
| `GET /issue/{key}/changelog` | `{values, startAt, maxResults, total, isLast}` (fallback) |
| `permissions/check` | **400 "Cannot check more than 1000 projects at a time"** for 1001 project IDs |

## Cost per call type (derived)

Formula (documented): **1 point per call + 1 per returned object, 2 per user object.** Two readings
of "returned object" are given, because the docs don't say whether embedded authors count:

- **lean:** only the top-level entities count (issues, histories, comments)
- **with authors:** every history and comment also carries an `author` user object (2 points). This is the conservative reading

| Call | lean | with authors |
|---|---|---|
| `search/jql` page of k issues | 1 + k | 1 + k |
| `changelog/bulkfetch` page of H histories | 1 + H | 1 + 3H |
| comments for n issues (`search/jql` with `fields=comment`) | 1 + n + c | 1 + n + 3c |

Measured densities: **5.7 status histories per issue**, **10.7 with the Team field** (what the
product needs: status + team; ADR-0020's minimal `fieldIds`), and 0.4 comments per issue.

## Per discovery of N cases (derived)

Search pages ⌈N/100⌉ plus bulkfetch pages ⌈H/672⌉, with H = N × 10.7 (status + team). Comments,
when suggestions are on, are sampled ≤ 50.

| N | REST calls | Points, lean | Points with comments, lean | Points, with authors | Points with comments, with authors |
|---|---|---|---|---|---|
| 30 | 2 | 353 | 396 | 995 | 1,062 |
| 100 | 3 | 1,173 | 1,244 | 3,313 | 3,424 |
| 500 | 13 | 5,863 | 5,934 | 16,563 | 16,674 |

Status only (no team field), for comparison: 203 / 672 / 3,360 lean and 545 / 1,812 / 9,060 with
authors.

## Per conformance check (derived)

One resolved issue: one search hit (1 + 1) plus one bulkfetch of its history (1 + 10.7 × weight).
That is **13.7 points lean, 35.1 with authors**. Batching checks into one bulkfetch saves only the
per-call point: histories dominate.

## Hourly capacity inside 65,000 points (app-wide, all tenants)

| | lean | with authors |
|---|---|---|
| conformance checks per hour | 4,744 | 1,851 |
| discoveries of N = 100 per hour (with comments) | 52 | 18 |
| discoveries of N = 500 per hour (with comments) | 10 | 3 |

**Active sites before the per-tenant tier is needed.** Assumed load per active site:

| Profile | Assumed load per site per hour | Points per site per hour (lean / authors) | Active sites (lean / authors) |
|---|---|---|---|
| light | 2 checks + one N = 100 discovery a day | 79 / 213 | **820 / 305** |
| medium | 10 checks + one N = 500 discovery a day | 384 / 1,046 | **169 / 62** |
| heavy | 20 checks + one N = 500 discovery a day | 521 / 1,397 | **124 / 46** |

**Correction to ADR-0020.** The "about 500 sites" estimate holds only for light use under the lean
reading. Under the conservative reading and medium use, the shared budget runs out at about
**60 active sites**. Apply for the per-tenant tier before about 50 active sites. M3-11 must prove
these numbers under load. Conformance cost is the lever: a check could fetch only the histories
since approval, but bulkfetch has no time filter, so that would need the per-issue changelog with
paging.

## Limits

- Derived, not observed. If Jira counts objects differently (nested fields, per-page minimums), the
  real cost differs. The two readings bracket the likely range.
- One project, one issue type, synthetic history (seeded through the API in minutes).
- The burst limiter was not tripped, so the 429 shape (`Retry-After`, `RateLimit-Reason`) is not recorded.
