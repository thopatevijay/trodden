# 0020. Scaling is modelled in Jira points

Status: accepted (2026-12-12, /kickoff Approval 2); amended 2026-12-15 with M3-11's measured points: apply for the per-tenant tier before launch (see Measured (M3-11)); amended 2026-12-15 with the design response to M3-11 (named field lookup, reconciler watermark), then re-measured live the same day (see Measured after the design response): the two levers hold; the Teamwork Graph sweep (M3-06) is now the largest term; the per-tenant tier application stays "before launch"; amended 2026-12-17 (M4-11, ADR-0034): the Teamwork Graph sweep re-lists only on an access change or a 24 h backstop, re-measured (see Measured after the Teamwork Graph re-list change)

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

## Design response to M3-11, 2026-12-15

Owner decision on #42: fix the two measured levers, then re-measure live before M4. The Measured tables above are left exactly as measured. The figures below are **projected, not measured**, until the re-measure replaces them.

**Agent read: name only the rule fields (BL-01 7707285373).**
- `namesFor` calls `GET /rest/api/3/field/search?id=<f1>&id=<f2>&maxResults=<k>` as the user. That endpoint needs only "Permission to access Jira" (OpenAPI spec), so it works for every agent caller, unlike an admin-only call. It returns only the k fields a branch rule reads: 1 + k points, not 345.
- The answer is filtered to the requested IDs, and at most 50 IDs are sent (one page). Rule fields past the cap, or absent from the answer, fall back to the work type's create metadata name, then to the bare ID, as before. Keys stay field IDs (ADR-0024). Names stay untrusted text, capped at 120 characters, inside the envelope (ADR-0012).
- **Staleness bound: none.** The name is read live on every agent read, so a field the owner renames shows its new name on the next read. Nothing is cached.
- **Rejected:** a KVS cache of the full field map with a TTL. It costs 345 points per refresh, shows a renamed field's old name for up to the TTL, and a site-wide cache would bypass per-user field visibility. The per-type create metadata alone: it omits fields off the create screen.

**Reconciler: read only since the last successful pass (BL-01 7723258325).**
- Per procedure version, KVS holds a watermark `reconcile:watermark:<procedureId>:<versionN>` (`{ at }`, epoch ms): the time from which the next pass must read. Without one (a new version, or the first pass after this change), the pass reads from approval, as before.
- The search is `resolved >= "-<m>m" ORDER BY resolved ASC`. The relative minutes need no time zone, which removes the old 24 h JQL margin. Oldest first, so a capped page (500, `SWEEP_MAX_ISSUES`) still makes progress. Issues before the exact `since` are cut client-side.
- **The watermark advances only after the search, the SQL split and the enqueue all succeed.** A failed or missed pass leaves it in place, so the next pass reads the whole gap. It advances to:
  - the last resolution read, if the page was capped (catch-up continues next hour)
  - otherwise the pass start minus 15 minutes (`INDEX_LAG_MS`: issues the search index has not yet caught)
  - and never past the earliest resolution that is still unchecked and is under 24 hours old (`PIN_MAX_MS`). An enqueued check that fails is re-enqueued every hour for 24 hours. After that, the pass logs it as `abandoned` and stops pinning, so one broken issue cannot pin the window open forever. This is a deliberate change: the old pass re-enqueued a stuck issue every hour while it stayed among the 500 newest.
- Checks stay idempotent (UNIQUE key on issue, resolution and version): an issue read twice inside the overlap is enqueued at most again and written once. The watermark is a single KVS key per version, written by the one hourly trigger. No SQL schema changes.
- **Rejected:** trimming `fields=` alone: the pass already asks for `resolutiondate` only, and points count objects, not fields. A count-only query first: it saves nothing when the window is empty (1 point either way).

**Projected, not measured:**
- **Agent read:** the measured read named 2 rule fields. Swapping its 345-point field call for a 3-point lookup gives 5 calls, 13 points lean and 15 with authors (355 − 345 + 3; 357 − 345 + 3). The offline replay on the TRODJR recordings asserts 5 calls and 16 / 18 points, of which the field lookup is 3 (its project and status recordings are larger than the sample's).
- **Reconciler pass with no new resolutions:** 1 call and 1 point per procedure, against 557 measured for 3 procedures. At the §1 load (20 procedures, 24 passes, 240 resolutions a day, each re-read in about 1.27 passes because of the 16-minute overlap), that is about 785 points per site per day, against 89,120.
- **Per site per day:** about 17,494 lean and 23,305 with authors, against 447,829 / 453,640. That is 89 / 66 sites inside 65,000 points per hour at an even spread, and 17 / 13 at a 5× peak hour. The per-tenant tier application stays "before launch" until the re-measure confirms these numbers.
- The live re-measure adds a new dated "Measured" section, which `scripts/load/points-report.mjs --check` verifies.

## Measured after the design response, 2026-12-15

Evidence: [`docs/evidence/points-load-test-v2.json`](../evidence/points-load-test-v2.json) and the "Re-measure" section of [`points-load-test.md`](../evidence/points-load-test.md). The M3-11 JSON and tables above are the baseline and are unchanged.
- **Run:** one dev site, app 12.6.0 (development; PR #110 merged with main at 01d79d6, including M3-06 #102), 2026-12-15 13:45 UTC to 16:18 UTC. Same flows, labels, formula and §1 assumptions as M3-11. Points are derived, as above. No points header was seen (`pointsSource: derived`).
- **Reconciler passes were taken at :18 past the hour.** That is when the hourly trigger fired on this deploy, not :56 as in M3-11. The first pass after the deploy (14:18) was skipped as planned. The 0-missing pass is 15:18, after nothing was resolved. The pass after 20 more is 16:18, after TRODLOAD-501 to 521 were resolved between 15:21 and 15:23. TRODLOAD v1 was approved at 13:51, before the first pass.
- **The Teamwork Graph sweep shares the runId.** Since M3-06 the hourly run is `[conformance, teamwork-graph]`, both under one `rec-…` runId. The report splits the run at the conformance sweep's `reconcile` line. The "Reconciler pass" rows are the conformance sweep only, and the Teamwork Graph sweep is its own row (`<runId>#teamwork-graph`), scaled per procedure like the reconciler.
- `node scripts/load/points-report.mjs --check docs/evidence/points-load-test-v2.json docs/adr/0020-scaling-in-points.md` recomputes the tables below from the JSON.

| Flow | Jira calls | Objects | Points, lean | Points, with authors |
|---|---|---|---|---|
| Discovery, 50 sample cases | 55 | 661 | 716 | 1,266 |
| Discovery, 500 load cases, suggestions off | 9 | 2,625 | 2,634 | 6,190 |
| Discovery, 500 load cases, suggestions on | 59 | 2,625 | 2,684 | 6,240 |
| One conformance check | 3 | 5 | 8 | 14 |
| Reconciler pass, 0 missing checks | 4 | 0 | 4 | 4 |
| Reconciler pass, after 20 more items resolved | 4 | 21 | 25 | 25 |
| Teamwork Graph sweep, same hourly run (M3-06) | 8 | 4 | 168 | 172 |
| One agent read (with the permission call) | 4 | 5 | 9 | 11 |

| Per site per day | lean | with authors |
|---|---|---|
| Discovery (re-discovery of each procedure monthly) | 1,789 | 4,160 |
| Conformance checks | 1,920 | 3,360 |
| Reconciler passes | 480 | 480 |
| Teamwork Graph sweep (hourly audience re-list) | 20,160 | 20,640 |
| Agent reads | 9,000 | 11,000 |
| **Total points per site per day** | 33,349 | 39,640 |
| Sites inside 65,000 points per hour, even spread | 46 | 39 |
| Sites inside 65,000 points per hour, 5× peak hour | 9 | 7 |
| Active sites at which the per-tenant tier is needed | 9 | 7 |

| Timing | Measured | SLO |
|---|---|---|
| Discovery wall time, 50 cases | 4 s | n/a |
| Discovery wall time, 500 cases | 6.4 s | ≤ 300 s |
| Resolve to verdict | 3.5 s | ≤ 120 s |

**Old (M3-11, app 11.61.0) against new (app 12.6.0), with authors:**

| | M3-11 | Now |
|---|---|---|
| One agent read | 5 calls, 357 points | 4 calls, 11 points |
| Reconciler pass, 0 missing (conformance sweep) | 7 calls, 557 points, 3 procedures | 4 calls, 4 points, 4 procedures |
| Reconciler pass, after 20 more resolved | 7 calls, 557 points | 4 calls, 25 points (reads the 21 new resolutions only) |
| Teamwork Graph sweep per hourly run | not built | 8 calls, 172 points (2 of 4 versions re-listed) |
| Total per site per day | 453,640 | 39,640 |
| Sites inside 65,000 points per hour, even spread | 3 | 39 |
| Sites inside 65,000 points per hour, 5× peak hour | 0 | 7 |

**What the numbers say:**
- **Agent read:** the field lookup is 1 call, 2 objects, 3 points: `field/search?id=` for the 2 rule fields. It was 345 points. On 12.6.0 the read also no longer needs the status-names call, because #113 stores the LLM wording in the version. A read that does need status names (a step without stored wording) is 5 calls, 13 lean / 15 with authors, measured on 12.3.0 (`agt-26d29aed-44a9-44c5-8ddf-a347e9b51dbf`). At 15 points per read the total is 43,640 per site per day: 35 sites at an even spread, 7 at the peak.
- **Reconciler:** a pass with nothing new costs 1 call and 1 point per procedure, as projected. The pass after 21 resolutions read exactly those 21 issues (22 points for TRODLOAD's search). M3-11's pass re-read the 500 newest. All 21 were checked by the resolve trigger within 1.8 to 3.6 s, so the pass enqueued 0, as in M3-11. Points do not depend on that split.
- **The Teamwork Graph sweep (M3-06) is now the largest term: 20,160 lean / 20,640 with authors per site per day.** Every hour it re-lists the audience of each published version: about 84 points lean / 86 with authors per version. 79 of those points are one `user_search` that returns the site's 39 users at 2 points each. In this pass 2 of 4 versions were re-listed; the other 2 were not in a published state. At steady state every published version is re-listed: 24 × 20 × 86 = 41,280 per site per day with authors. The site total is then 60,280: 25 sites at an even spread, 5 at a 5× peak. The `user_search` cost also grows with the number of users who can browse the project, so a larger site costs more than this 39-user dev site. Not fixed here; it is the next lever.
- **Without the Teamwork Graph sweep** (the two levers alone): 19,000 per site per day with authors (13,189 lean). That is 82 sites (118 lean) at an even spread, 16 (23 lean) at a 5× peak hour. The projection above was 23,305 with authors (66 / 13 sites). The measured figure is lower because the agent read lost its status-names call as well.
- **Discovery and conformance** reproduce M3-11 exactly. The seeded data and code paths are the same, and discovery still lists all fields once per run (345 points), which is outside the hot path.
- **SLOs:** both pass. Discovery of 500 cases took 6.4 s (≤ 5 min). Resolve to verdict took 3.5 s (≤ 2 min; the slowest of the 21 checks took 3.6 s).

**Decision:** the per-tenant points tier application stays **"before launch"**. Measured with authors, the §1 load fits 39 active sites at an even spread and 7 at a 5× peak hour; at Teamwork Graph steady state, 25 and 5. Both are far below the "about 500" of the original decision. The next lever is the Teamwork Graph re-list: re-list only on a signal, or less often than hourly. It needs its own ADR before code.

## Measured after the Teamwork Graph re-list change, 2026-12-17

Evidence: [`docs/evidence/points-load-test-v3.json`](../evidence/points-load-test-v3.json), [`teamwork-graph-relist.md`](../evidence/teamwork-graph-relist.md) (the live access-change check) and [ADR-0034](0034-twg-audience-relist-on-change.md). The M3-11 and v2 JSON files and tables above are unchanged.
- **Run:** one dev site, app 12.31.0 (development, branch of PR #137), 2026-12-17 07:48 to 10:51 UTC. Same formula and §1 assumptions as the sections above, plus one new assumption: `twgRelistEveryHours: 24`, ADR-0034's backstop. Points are derived; no points header was seen (`pointsSource: derived`). The hourly trigger fired at :48 past the hour.
- **Flows:**
  - TRODLOAD (project 10266) was reseeded by the owner with the same seed (500 cases), discovered with suggestions off (`b5996529…`), approved as v1 at 09:23 UTC (published to Teamwork Graph at 09:23:35), then found again with "Suggest from comments" on (`0ff978a4…`: 50 comment fetches; the load cases have no comments). That draft was not approved.
  - **The small discovery is TRODJR Task (60 cases, `60cdb4c6…`), not the sample's 50.** TROD was not discovered again, so the demo's v2 and its home row stay as they are. The row says so. The arithmetic doesn't use this flow.
  - Conformance: TRODLOAD-501…521 created and resolved (Received → Check amount → Refund issued → Closed) at 09:26–09:28 UTC; each was checked by the resolve trigger (the last check, `chk-1f13e2e3…`, is the row).
  - Reconciler and Teamwork Graph: the 09:48 pass read the 21 new resolutions and re-listed TRODLOAD v1 (new version, no stored signal). The 10:48 pass read nothing new and skipped all 3 versions on their signal.
  - Agent read: `get-approved-procedure` through the MCP tool on TROD / 10260 (v2), with the permission call (`agt-2a3ab437…`).
- **How the Teamwork Graph term is computed now** (`scripts/load/lib/report.ts`): per version per day, 24 passes at the measured signal-only cost per signalled version, plus one full re-list a day (the backstop) at the measured re-list pass's extra cost per re-listed version, times 20 procedures. It never assumes zero re-lists. A real access change adds one more re-list for that project's versions.
- `node scripts/load/points-report.mjs --check docs/evidence/points-load-test-v3.json docs/adr/0020-scaling-in-points.md` recomputes the tables below from the JSON.

| Flow | Jira calls | Objects | Points, lean | Points, with authors |
|---|---|---|---|---|
| Discovery, 60 cases (small project) | 4 | 755 | 759 | 1,443 |
| Discovery, 500 load cases, suggestions off | 9 | 2,629 | 2,638 | 6,194 |
| Discovery, 500 load cases, suggestions on | 59 | 2,629 | 2,688 | 6,244 |
| One conformance check | 3 | 5 | 8 | 14 |
| Reconciler pass, 0 missing checks | 3 | 0 | 3 | 3 |
| Reconciler pass, after 20 more items resolved | 3 | 21 | 24 | 24 |
| Teamwork Graph sweep, pass with no access change (signal only, ADR-0034) | 15 | 15 | 30 | 106 |
| Teamwork Graph sweep, pass that re-listed (access change) | 17 | 16 | 111 | 189 |
| One agent read (with the permission call) | 4 | 4 | 8 | 10 |

| Per site per day | lean | with authors |
|---|---|---|
| Discovery (re-discovery of each procedure monthly) | 1,792 | 4,163 |
| Conformance checks | 1,920 | 3,360 |
| Reconciler passes | 480 | 480 |
| Teamwork Graph sweep (signal hourly, re-list every 24 h or on a change) | 6,420 | 18,620 |
| Agent reads | 8,000 | 10,000 |
| **Total points per site per day** | 18,612 | 36,623 |
| Sites inside 65,000 points per hour, even spread | 83 | 42 |
| Sites inside 65,000 points per hour, 5× peak hour | 16 | 8 |
| Active sites at which the per-tenant tier is needed | 16 | 8 |

| Timing | Measured | SLO |
|---|---|---|
| Discovery wall time, 60 cases | 7.5 s | n/a |
| Discovery wall time, 500 cases | 8.2 s | ≤ 300 s |
| Resolve to verdict | 1.8 s | ≤ 120 s |

**Old (v2, app 12.6.0, hourly re-list) against new (app 12.31.0, ADR-0034), with authors:**

| | v2 (2026-12-15) | Now |
|---|---|---|
| Teamwork Graph pass, per version | 86 points, every hour (a user search of 39 accounts) | 35.3 points on an hour with no change (106 for 3 versions); a re-list adds 83 |
| Teamwork Graph sweep per site per day (20 published procedures) | 41,280 at steady state (20,640 as measured, 2 of 4 versions published) | 18,620 (lean 6,420), including the daily backstop re-list |
| Total per site per day | 60,280 at Teamwork Graph steady state (39,640 as measured) | 36,623 (lean 18,612) |
| Sites inside 65,000 points per hour, even spread | 25 at steady state (39 as measured) | 42 (lean 83) |
| Sites inside 65,000 points per hour, 5× peak hour | 5 at steady state (7 as measured) | 8 (lean 16) |

**What the numbers say:**
- **The Teamwork Graph sweep is still the largest term with authors (18,620), at 45% of its steady-state cost; lean it is second (6,420) after agent reads (8,000).** An hour with no access change makes no `user/permission/search`: per version, the permission scheme (2), issue security (1, a 404) and each granting role (2 lean; 2 more per user actor with authors). `/applicationrole` is read once per pass (5). The with-authors reading is dominated by role actors: each project's add-on access role lists 12 app accounts (24 points). The user search now runs once a day per version (the backstop) or on a real change.
- **It no longer grows with the site's users on a quiet hour.** It still grows with role actors, and the daily backstop re-list still grows with users (2 points per account).
- **Against the v2 table as measured** (39,640, where only 2 of 4 versions were published and the sweep was divided over 4), the total fell by 3,017 points per site per day. **Against v2 at Teamwork Graph steady state** (60,280, every version re-listed every hour), it fell by 23,657. The steady-state comparison is the like-for-like one: the new figure assumes all 20 procedures published.
- **Agent read:** 4 calls, 8 lean / 10 with authors (v2: 9 / 11). The read is the same code path; the TROD field lookup returned 1 field.
- **Discovery 500** reproduces v2 within 4 objects (2,629 against 2,625; the reseeded project's histories). Conformance and the reconciler reproduce v2 (the reconciler pass read 3 procedures, 1 point each, and the 21 new resolutions).
- **SLOs:** both pass. Discovery of 500 cases took 8.2 s (≤ 5 min); resolve to verdict took 1.8 s (≤ 2 min).
- **Not metered:** UI resolvers and the `sop-map` consumer (BL-01 7692797060), as before; the per-site figure leaves UI reads out. A team field adds its changelog history to discovery (BL-01 7763259928; TRODJR: +300 points per discovery of 60 cases), not in this arithmetic. Both are routed to the README's scaling section (M4-02).

**Decision:** the per-tenant points tier application stays **"before launch"**. Measured with authors, the §1 load with every procedure published fits **42 active sites at an even spread and 8 at a 5× peak hour** (25 and 5 before ADR-0034). The largest remaining terms are the Teamwork Graph sweep (18,620 with authors, mostly role actors' account IDs) and agent reads (10,000 at 1,000 reads a day).

