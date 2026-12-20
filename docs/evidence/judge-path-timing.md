# Judge path: where the waiting goes (v1.0.3 candidate)

Written 2026-12-20. A peer tester ran the JUDGES.md guided path on their own Rovo site in about
**25 minutes, "mostly waiting for the sample and the simulation"** (#44, 2026-12-19). This file times
each machine wait in that path from production logs, says which part is ours and which is Jira's or
Forge's, and records the one change made in v1.0.3.

## Sources and limits

- `forge logs -e production --since 48h -n 5000` taken 2026-12-20 11:05 UTC: 2,548 lines from
  2026-12-18 11:26 to 2026-12-20 11:07. Production was 5.2.0 to 5.4.0 (v1.0.0 to v1.0.2).
- **The tester's site is not in these logs.** `forge install list -e production` lists only our two
  sites, and every log line has `installationId: null`. Forge shows a production installation's logs
  only where the site admin shared them. The five runs below are **our own** guided-path runs on
  production (project IDs 10269, 10270, 10271, 10204 and 10273). So we cannot say which wait was slow
  for the tester.
- Recorded evidence: `m2-gate.md` (Load sample 53.7 s), `m3-gate.md`, `sample-load.md` (seed ≈ 34 s,
  dev), `simulate-new-work.md` (click → 10 checks ≈ 11 s, dev), `jira-points.md` (burst quotas),
  `migration-race.md` (first visit on a fresh install).
- Times are UTC. The click time is the resolver's `resolver_start` (or `resolver_done − ms`).
- The dev site was not used: a smoke-test worker held it until 12:00 UTC 2026-12-20.

## The timeline on production

| Wait | Runs (click → result) | Where the time goes | Whose |
|---|---|---|---|
| **Load sample**: click → "50 cases created" | 41.2 s (12-19 12:50), 43.7 s (13:45), 43.5 s (15:50), 54.1 s (12-20 11:02); m2-gate 53.7 s | `sample.load` resolver 10.1–12.6 s (about 23 admin calls as the user, in order: project, fields, screens, work type, statuses, workflow, scheme). Queue hop to the `sample-seed` consumer 1.5–1.7 s (12-20: not visible, the container was warm, so the 44 s from resolver to round end holds hop and round together). **Seed round 28.1–30.1 s**: 430 Jira calls, 6 cases in flight, each case's calls sequential. The page's next 2 s poll: ≤ 2.5 s (0.3 s on 12-20). No LLM. No 429. | Seed round: **ours** (the concurrency). Resolver: ours but order-dependent. Hop: Forge. |
| **Find the procedure**: click → draft on screen | 10.7 s (12-18), 8.0 s, 9.4 s (12-19), 14.1 s (12-20) | `discovery.start` 0.7–1.4 s; queue hop to `discovery-collect` 1.3–4.4 s; collect 1.2–1.8 s (3 Jira calls: fields, search, changelog bulk); hop to `discovery-label` 1.3–1.5 s; label 1.5–1.9 s (one LLM call, 1.0–1.1 s); next 2 s poll; `draft.get` 0.5 s | Mostly Forge queue hops and the LLM. Ours: the 2 s poll. |
| **SOP compare**: Compare → mappings | 4.4 s, 4.2 s, 4.1 s, 4.2 s (to `sop_map`), + ≤ 2 s poll | `sop.save` 0.5 s; hop 1.4–1.6 s; one LLM call 1.3–1.4 s; poll 2 s | Forge hop and LLM |
| **Simulate new work**: click → drift alert | 10.2 s (12-18 16:36), 11.5 s (12-19 13:04), 10.0 s (16:01); dev 11 s | `sample.simulate` 0.6–0.8 s; hop 1.4–2.1 s; **simulate round 6.8–7.6 s** (74 Jira calls, 10 cases, 6 in flight = two waves); each case queues its check as it resolves; last check → `DriftAlertRaised` 0.35–2.1 s (3 calls per check, in parallel consumers) | Round: **ours** (two waves). Hop and checks: Forge. |
| **Revise to v2**: click → v2 draft | 9.3 s (12-18), 7.9 s (12-19) | `drift.revise` 0.4–0.8 s, then the same collect → label chain as Find (60 cases) | As Find |
| Approve (v1, v2) | 0.7–1.3 s | one resolver | ours, fine |

**Sum of the machine waits on our site: about 1.5 minutes** (Load ≈ 45 s, Find ≈ 10 s, SOP ≈ 5 s,
Simulate ≈ 10 s, Revise ≈ 9 s). The rest of the tester's 25 minutes was reading, the Rovo chat, the
issue panel and MCP steps, and whatever their site added, which we cannot see.

**Jira rate limiting:** no Jira 429 in the 48 h (`httpStatus: 429` appears only on Forge SQL's DDL
limit during the 13:41 fresh-install migration race, already recorded in `migration-race.md`). The
lowest `burstRemaining` on any logged Jira call was 188. The seed's own calls go through the admin
transport, which logs no `jira_call` lines, but nothing logged `sample_seed_rate_limited`.

**UI polling is not the slow part:** every running state polls every 2 s (`POLL_MS` in
`SampleWorkspace.tsx`, `ProjectPage.tsx`, `SopPanel.tsx`; `discovery.status`). Measured poll gaps are
2.4–3.0 s (2 s plus the resolver). Shortening them saves at most about 1 s a step and doubles
resolver traffic, so they are unchanged.

**A fresh install's first visit** (not in the five runs): on 12-19 13:41 the admin page showed
"Setting up…" for about 57 s, because three concurrent first calls hit Forge SQL's DDL limit
(25 per minute) and the install trigger finished the schema (`migration-race.md`). On 15:48 the
install trigger had finished in 13 s before the page opened. Changing the migration retry is not a
safe last-day change and is left as is.

## What changed in v1.0.3

### `SEED_CONCURRENCY` 6 → 12 (`src/handlers/sample/seed.ts`)

The seed and simulate rounds are the only machine waits that are both ours and large. Each case's
calls stay strictly sequential (Team before each transition), so only the number of cases in flight
changes.

Measured offline with a fake clock in Jira round trips (`src/handlers/consumers/sample-seed.latency.test.ts`):
every call waits for the next tick, and a tick fires only when every lane is waiting, so the tick
count is the critical path in Jira latencies. SQLite is synchronous in tests, so SQL costs no ticks.

| Cases in flight | 4 | **6 (v1.0.2)** | 8 | 10 | **12 (v1.0.3)** | 16 | 52 |
|---|---|---|---|---|---|---|---|
| Load sample, round trips (430 calls) | 114 | **76** | 61 | 49 | **41** | 34 | 15 |
| Simulate batch, round trips (74 calls) | 21 | **14** | 14 | 9 | **9** | 9 | 9 |

The test is red at 6 (in-flight 6, not 12; the batch is not one wave) and green at 12.

**Before → after, computed** from production's measured rounds (28.1–30.1 s for 76 round trips, about
0.38 s each; simulate 6.8–7.6 s for 14, about 0.5 s each, which includes the round's SQL reads):

| Step | v1.0.2 measured | v1.0.3 computed | Saved |
|---|---|---|---|
| Seed round | 28–30 s | ≈ 15–16 s | ≈ 13–14 s |
| Load sample, click → "50 cases created" | 41–54 s | ≈ 28–40 s | ≈ 13–14 s |
| Simulate round | 6.8–7.6 s | ≈ 4.4–4.9 s | ≈ 2.5–3 s |
| Simulate, click → drift alert | 10–11.5 s | ≈ 7.5–9 s | ≈ 2.5–3 s |

On a site where Jira answers more slowly, the saving grows in proportion (it is 35 of 76 round trips).
These are computed, not live: the dev site was held, and production is not deployed without the owner.
After a deploy, `sample_seed_round` and `sample_simulate_round` now log the round's `ms`, which measures it.

**Limits, checked:**

- Jira: same 430 / 74 calls, so the same points (ADR-0020). Peak about 12 calls in flight, about
  27 calls/s at 0.4 s each, against burst quotas of 200–400 (`jira-points.md`; 120 parallel GETs drew
  no 429). Per-issue write limit (20 per 2 s) untouched: one case is one sequential lane.
- 429: unchanged. `AdminError('rate_limited')` requeues `{ projectId }` after `Retry-After` (5–120 s);
  covered by the existing tests.
- Forge SQL: one small write per Jira call, about 27/s at peak, against 150 DML requests per second per
  install (developer.atlassian.com, Forge SQL limits).
- Forge: the consumer's round stops starting work at 120 s, far under its 300 s timeout; nothing in
  a resolver changed. No `requestJira` cap on concurrent calls.
- Idempotence: claims, generations and the "resume from steps done" logic are unchanged. The
  "killed halfway" test now kills after 80 transitions (not 160), because 12 lanes create all 52
  issues by about the 100th; it still proves exactly 50 resolved and no duplicate seed index.

### Not changed, and why

| Candidate | Why not |
|---|---|
| UI poll intervals | already 2 s; ≤ 1 s a step to gain |
| Merge `discovery-collect` and `discovery-label` | saves one Forge hop (≈ 1.4 s) but changes the pipeline's ADR-0005 shape |
| Parallel schema calls in `sample.load` (10–12.6 s) | each admin call looks up before it creates and none is idempotent in Jira (BL-01 7653265516); order matters for screens, scheme and workflow |
| Migration retry on first visit | Forge SQL DDL limit; a change here is riskier than the ≈ 30 s it could save once per install |
| More than 12 in flight | 16 saves 7 more round trips (≈ 3 s) for a third more concurrent calls on a judge site we cannot watch |

## Live, v1.0.3 (production Forge 5.5.0), 2026-12-20

Measured on the dev site after the v1.0.3 deploy (seeding 12 at a time), from `forge logs -e production`:

| Step | Before (v1.0.2) | v1.0.3, measured |
|---|---|---|
| `sample_seed_round` (52 cases) | 28–30 s | **16.1 s** (`ms` 16064) |
| Load sample, click → "50 cases created" | 41–54 s | about 27 s server-side; ≤ 34 s in the UI (coarse polling) |
| `sample_simulate_round` (10 cases) | 6.8–7.6 s | **3.75 s** (`ms` 3750) |
| Simulate, click → "Drift: 1 open alert" | 10–11.5 s | ≤ 15 s in the UI (first check) |

No `429`, `RATE_LIMIT`, warn or error lines in the 30 minutes of logs. Counts unchanged: 9 of 9, 7 of 7, SOP 2 / 1 (0 of 31), drift 6 of 10 / 4 of 10.
