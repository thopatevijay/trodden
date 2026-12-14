# "Simulate new work" on the dev site (M3-05)

Measured on **2026-12-14** on the development environment, app **11.28.0** (branch
`feat/m3-05-simulate-new-work-13-12-2026`, merged with main `132505b`). The sample is project **TROD**
(id 10253), procedure "Refund over policy limit" with **v1 approved** (approved earlier from 50
seeded cases; ADR-0030 loader-as-admin fix). No personal data below: issue keys and IDs, counts,
times (UTC), and the app's own log events.

## What was clicked

Admin page → Sample workspace → **Simulate new work** (one click at 05:35:55Z).
`sample_simulate_started` logged `count: 10` for project 10253; the batch's queue job carried only
`{ projectId, batchSeed }`. The page polled every 2 s and ended on "10 sample cases resolved and
queued for checking."

## The batch: 10 tagged, resolved cases

| Key | Issue ID | Account type | Resolved (UTC) | Check (v1) | Check written (UTC) |
|---|---|---|---|---|---|
| TROD-55 | 66712 | not Enterprise | 05:36:01.255 | conforming | 05:36:03.998 |
| TROD-56 | 66713 | Enterprise | 05:36:01.240 | deviating (1) | 05:36:04.044 |
| TROD-57 | 66714 | not Enterprise | 05:36:01.192 | conforming | 05:36:03.763 |
| TROD-58 | 66715 | Enterprise | 05:36:01.315 | deviating (1) | 05:36:04.108 |
| TROD-59 | 66716 | not Enterprise | 05:36:02.351 | conforming | 05:36:05.061 |
| TROD-60 | 66717 | not Enterprise | 05:36:02.446 | conforming | 05:36:05.148 |
| TROD-61 | 66718 | Enterprise | 05:36:04.662 | deviating (1) | 05:36:05.890 |
| TROD-62 | 66719 | Enterprise | 05:36:05.099 | deviating (1) | 05:36:06.434 |
| TROD-63 | 66720 | Enterprise | 05:36:04.940 | deviating (1) | 05:36:06.372 |
| TROD-64 | 66721 | Enterprise | 05:36:04.904 | deviating (1) | 05:36:06.233 |

- All 10 carry the `trodden-sample` label and are resolved (Done).
- **10 checks** for v1 (`event: conformance`, `outcome: checked`, `versionN: 1`, one per issue),
  **4 conforming** and **6 deviating**, each with exactly one deviation. Duplicate deliveries (the
  issue trigger and the sample consumer both enqueue) logged `outcome: duplicate` and wrote nothing.
- The 6 deviating checks are exactly the 6 Enterprise cases (JQL `"Account type" = Enterprise` over
  the batch). JQL `status WAS "Legal check"` over the batch returns **none**: the 6 skipped the legal
  check that the v1 rule (Account type = Enterprise) expects, so their single deviation is
  **`skipped:<legalCheckKey>`** (6 skipped). The 4 others are not Enterprise and don't need it.
- Each check cost **3 Jira calls** (`jiraCalls: 3`: issue, attributes, changelog).

## Timing

| | UTC |
|---|---|
| Click | 05:35:55 |
| Last case resolved (TROD-62) | 05:36:05.099 |
| 6th `skipped` check written | 05:36:06.434 |
| 10th check written | 05:36:06.434 |

**Last resolution → 6th skipped check: 1.3 s** (SLO ≤ 2 min). Click → all 10 checks: about 11 s.

## Known issue seen in the same logs

Drift evaluation ran after each check and logged `DriftEvaluate … outcome: failed` 10 times: the
known Forge SQL `LIMIT ?` failure (BL-01 7687749739), owned outside M3-05. It never fails the check
(the hook catches and logs), so all 10 checks were written. M3-05's ACs don't depend on the drift
page; the alert itself is M3-04's and is proven at M3-GATE once that fix lands.

## Remove sample (AC 5)

1. The first "Remove sample" **stopped by design**: "Project TROD has work items Trodden didn't
   create". The only untagged items were two `trodden-eval` items made by another ticket's eval
   (TROD-53, TROD-54). The 10 simulated cases are all labelled `trodden-sample` and did not trigger
   the foreign-items guard. Those two were deleted by their owner, then:
2. "Try removing again" → **Sample removed**. Afterwards:
   - `GET /rest/api/3/project/10253` → "No project could be found with id '10253'."
   - `GET /rest/api/3/issue/66712` (TROD-55) → "Issue does not exist or you do not have permission to see it."
   - JQL `id in (66712 … 66721)` → **0 issues**: every simulated case is gone with the project.

A fresh sample was then loaded and v1 approved again for the next tickets (see the release note on #36).
