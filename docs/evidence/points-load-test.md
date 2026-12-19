# Points and load test (M3-11)

**Status: measured on the dev site, 2026-12-14/15, app 11.61.0; re-measured after the design response on 2026-12-15, app 12.6.0 (see "Re-measure" at the end).** The numbers are in "Numbers" below and in
`docs/evidence/points-load-test.json`. ADR-0020's "Measured (M3-11)" section and architecture §11 quote them.
Points are derived, not observed (see Method).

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
- So a re-measure starts with the owner: an agent session can't export those variables (it never reads
  `.env`). The owner exports them in their own shell, runs `node scripts/load/seed-load-project.mjs
  --count 500` before the session, and `--remove` after it (BL-01 7799188952). M4-11's re-measure ran
  that way, on TRODLOAD 10266 reseeded by the owner.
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

## Numbers (live run, 2026-12-14/15, app 11.61.0)

The tables are `points-report.mjs` output on the combined logs. The JSON is `docs/evidence/points-load-test.json`, and ADR-0020 has the same tables (`--check` verifies them).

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

**Runs used** (runIds in the JSON, passed with `--label`):

| Flow | runId | What ran |
|---|---|---|
| discovery50 | `4d58ec4f-55f4-4a81-915e-08a6f57603f0` | "Find the procedure again" on TROD (sample, 50 resolved cases; suggestions on: 50 comment fetches, 14 comments) |
| discovery500Off | `1da0f1ba-cb08-415c-99ae-a65f03918450` | first discovery on TRODLOAD (500 cases), suggestions off |
| discovery500On | `4d957e0e-77ad-4788-8d26-bb51dbf57adb` | TRODLOAD again with "Suggest from comments" on (50 comment fetches; the load cases have no comments) |
| conformance | `chk-ede5250a-9a20-4748-acdf-3bd08588c584` | TRODLOAD-501 created and resolved (Received → Check → Issue refund → Done) after TRODLOAD v1 was approved; verdict conforming |
| reconciler0 | `rec-0a6ab72c-5fe0-465b-8e5a-7bb57a948582` | the 17:56 UTC pass, the first after TRODLOAD v1 was approved, with nothing resolved since approval (3 procedures) |
| reconciler20 | `rec-9a806592-990c-4bf7-847c-e9651269a10a` | the 04:56 UTC pass (2026-12-15) after TRODLOAD-501…521 were resolved since approval |
| agentRead | `agt-e034601b-b7b3-4683-9597-477210dc830e` | `get-approved-procedure` through the MCP tool on TROD and its work type (with the permission call) |

**Deviations from the plan, stated plainly:**
- **Reconciler pass with 20 missing checks:** the 20 issues were resolved since approval, but the resolve trigger checked each one within seconds, so the pass enqueued 0. The Jira points of a pass don't depend on that split: the search returns every issue resolved since approval, and the checked/missing filter runs in SQL. So the pass is the right measure of its Jira cost. It was picked with `--label`. It read the same 550 objects as the 0-missing pass: TRODLOAD's search is capped at the 500 newest resolved issues (`SWEEP_MAX_ISSUES`), so the 21 new resolutions displaced older ones.
- **Discovery 500, suggestions off:** turning "Suggest from comments" on at 17:17 UTC ran the suggest step on the existing off run `1da0f1ba…`. Its comment fetches after 17:10 UTC were dropped from the report input, so the off figure is the run as it ran before the setting changed.
- **Combined input:** the per-flow `forge logs -n` captures were combined into one de-duplicated, time-ordered file.
- **Durations:** sample and load timestamps are seed-time. The timings above are system timings (run created → drafted; resolved → verdict), not case durations.

**Levers found** (BL-01): the agent read's full field list (7707285373), the reconciler's since-approval re-read (7723258325), and the newly advertised points policy header, not yet captured (7723258913).

## Limitations

- Derived points: if Jira counts objects differently (nested fields, per-page minimums), the real cost differs; the two readings bracket it.
- One dev site: cross-tenant figures are arithmetic from per-site measurements, labelled as such.
- Load data is seeded through the API in minutes, so the 500 cases' timestamps are seed-time (no durations are read from them).
- Suggestions on vs off differ only once M3-08's comment sampling has landed; until then the report notes that no discovery fetched comments.
- Every step of the TRODLOAD draft shows "Team not recorded". This is expected, not a fault: [ADR-0031](../adr/0031-step-team-and-option-names.md) reads a team field only for the sample project, and any other project has none until a team-field setting exists (an open owner decision; BL-01 7707555188). The load cases do set the sample's Team field before each transition. So TRODLOAD discovery asked `changelog/bulkfetch` for status changes only. With a team field, the same call asks for both fields, so the call count would not change. The effect on points (more history items per response) was not measured.
- Unused schemes the project template creates for `TRODLOAD` stay after `--remove` (Jira keeps unused schemes). They hold no data.

## Re-measure after the design response (2026-12-15, app 12.6.0)

The JSON is `docs/evidence/points-load-test-v2.json`. ADR-0020's "Measured after the design response" section has the same tables and the comparison with M3-11 (`--check` verifies them). The M3-11 JSON above stays as the baseline.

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

**Runs used** (passed with `--label`):

| Flow | runId | What ran |
|---|---|---|
| discovery50 | `722b8905-c046-4b3e-8f13-def8afdd4ff0` | "Find the procedure again" on TROD (suggestions on: 50 comment fetches, 14 comments). Draft v5 was not approved |
| discovery500Off | `83030ceb-2670-45cb-bf65-abc53272b3c0` | first discovery on the reseeded TRODLOAD (500 cases), suggestions off. Approved as v1 at 13:51 UTC |
| discovery500On | `b6715435-93c1-411b-b436-ab945ea14034` | TRODLOAD "Find the procedure again", then "Suggest from comments" turned on for that draft (50 comment fetches, no comments). Draft v2 was not approved |
| conformance | `chk-9f9ed057-bcd2-44a6-9043-45295048aa33` | TRODLOAD-501 created and resolved (Received → Check order and amount → Issue refund → Done); verdict conforming |
| reconciler0 | `rec-a227a5a4-586f-4ac8-a25f-4dee5456a12d` | the 15:18 UTC pass, nothing resolved since the 14:18 pass (4 procedures) |
| reconciler20 | `rec-e90f00a5-e8f4-4b1e-b0d5-0103c770dbc2` | the 16:18 UTC pass, after TRODLOAD-501…521 were resolved between 15:21 and 15:23 UTC |
| twgSweep | `rec-a227a5a4-…#teamwork-graph` | the Teamwork Graph part of the reconciler0 run (versions 4, re-listed 2) |
| agentRead | `agt-d8492f3d-42bc-4e95-b454-867c64126cb9` | `get-approved-procedure` through the MCP tool on TROD / 10255 (v4), with the permission call |

**Deviations, stated plainly:**
- **Pass times:** the hourly trigger fired at :18 past the hour on this deploy, not :56. The first pass after the deploy (14:18, `rec-049b9b61-af48-480f-a21c-1d4e8c2ac116`) was skipped. Each procedure's watermark was set there.
- **Split run:** the hourly run carries the conformance sweep and then the Teamwork Graph sweep (M3-06) under one runId. `points-report` splits it at the conformance sweep's `reconcile` line (unit-tested). The Teamwork Graph sweep is its own row.
- **Pass after 20 resolved:** all 21 issues were checked by the resolve trigger within 1.8 to 3.6 s, so the pass enqueued 0, as in M3-11. It read the 21 new resolutions only (TRODLOAD's search: 21 objects, 22 points).
- **Agent read:** on 12.6.0 the read makes 4 calls. #113 stores the LLM wording in the version, so no status-names call is needed. The 12.3.0 read before that merge (`agt-26d29aed-44a9-44c5-8ddf-a347e9b51dbf`) made 5 calls, 13 lean / 15 with authors. ADR-0020 quotes both.
- **Discovery 500 timing** is the suggestions-on run's wall time (6.4 s); the off run took 9.1 s. Discovery figures equal M3-11's exactly: same seed, same code path.
- **Combined input:** the per-pass `forge logs -n` captures were combined into one de-duplicated, time-ordered file, as in M3-11.

**Live checks:**
- `GET /rest/api/3/field/search?id=…` as the user (the site owner) returned 200, with 3 values for 3 IDs. It is re-recorded as `fixtures/jira/field-search-ids.json`. Nothing needed scrubbing: no account IDs, emails, names or hosts.
- As a non-admin: **not verified**. The dev site has no non-admin account yet (P-18).

**LLM spend for the re-measure:** 3 label calls (1,163 + 149, 1,163 + 149 and 1,169 + 148 tokens) and 1 comments call (2,288 + 322). On Haiku 5.5 at $0.50 / $2.50 per million that is **about $0.0048**. The agent reads and reconciler passes make no LLM calls.

## Re-measure after the Teamwork Graph re-list change (2026-12-17, app 12.31.0)

The JSON is `docs/evidence/points-load-test-v3.json`; ADR-0020's "Measured after the Teamwork Graph re-list change" section has the tables, the old/new comparison and the decision (`--check` verifies them). The live access-change check is in `teamwork-graph-relist.md`.

**Runs used** (picked by shape, no `--label`):

| Flow | runId | What ran |
|---|---|---|
| discovery50 | `60cdb4c6-5dff-448d-9f82-ddff7c8fa2f4` | TRODJR Task "Find the procedure again" (60 cases, suggestions off); TROD left untouched |
| discovery500Off | `b5996529-576d-4f21-b2e2-acb556ba3413` | first discovery on the reseeded TRODLOAD (10266, 500 cases), suggestions off; approved as v1 at 09:23 UTC |
| discovery500On | `0ff978a4-63b1-44a2-9699-97ca694f7c33` | TRODLOAD "Find the procedure again", then "Suggest from comments" on for that draft (50 comment fetches, no comments); not approved |
| conformance | `chk-1f13e2e3-e46b-48e3-8407-db02bf706dd0` | the last of TRODLOAD-501…521, created and resolved 09:26–09:28 UTC; verdict conforming |
| reconciler0 | `rec-a7339092-10c8-4df2-a8d4-b788d9b3baeb` | the 10:48 UTC pass, nothing resolved since the 09:48 pass (3 procedures) |
| reconciler20 | `rec-d0faa35e-5355-4d3c-bc15-1d2995b76f7e` | the 09:48 UTC pass, after TRODLOAD-501…521 were resolved (read the 21 new resolutions; the resolve trigger had checked all 21, so it enqueued 0) |
| twgSweep | `rec-a7339092-10c8-4df2-a8d4-b788d9b3baeb#teamwork-graph` | the Teamwork Graph part of the 10:48 pass: 3 signals read, 3 skipped, no user search |
| twgRelist | `rec-d0faa35e-5355-4d3c-bc15-1d2995b76f7e#teamwork-graph` | the Teamwork Graph part of the 09:48 pass: 3 signals read, TRODLOAD v1 re-listed (no stored signal yet), 2 skipped |
| agentRead | `agt-2a3ab437-8824-4164-b90f-fce85af2d6dc` | `get-approved-procedure` through the MCP tool on TROD / 10260 (v2), with the permission call |

**Report changes (M4-11):** the Teamwork Graph sweep is scaled per signalled version, plus one re-list a day per version (the ADR-0034 backstop, `twgRelistEveryHours: 24`) at the re-list pass's measured extra cost; the reconciler passes are picked by the resolutions they read when the resolve trigger checked everything first; a small discovery on a project other than the sample shows its own case count.

**LLM spend for the re-measure:** 3 label calls (1,182 + 153, 1,182 + 153 and 1,080 + 109 tokens), no comments call (the load cases have no comments). On Haiku 5.5 at $0.50 / $2.50 per million that is **about $0.0028**.

