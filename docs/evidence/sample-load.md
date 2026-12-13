# Sample workspace: live load, kill and resume, remove, adopt (M2-04)

Measured on the dev site on 2026-12-13 (UTC), against Trodden's **development** environment (8.0.0 to
10.x). Production was not touched. Every action was a click on Trodden's own admin page (Jira settings →
Apps → Trodden, DEV) as the site admin. The counts are JQL run as the same admin.

## AC 5: "Load sample" reaches ready

| Measure | Value |
|---|---|
| Click to "ready" on the page | **≤ 63 s** (click 02:19:00; the page showed ready at the next poll after the consumer's last round, 02:19:48) |
| `sample.load` resolver (key probe, project, fields, screens, work type, statuses, workflow, scheme, read-back, property; as the user) | **13.1 s** (later loads: 14.1 s) |
| Seeding (52 issues, asApp, 6 in parallel, one consumer round) | **≈ 34 s** (resolver done 02:19:14 → `sample_seed_round` 52/52 at 02:19:48) |
| Target (≤ 5 min; the architecture's sample reset budget is ≤ 2 min) | met |

- Runtime key: **TROD**. Project names follow `Trodden sample: refunds (<KEY>)`.
- `project = TROD AND labels = trodden-sample AND resolution IS NOT EMPTY` → **50**.
- 52 labelled issues, with 52 distinct `trodden.seed.index` values (0–51).
- Unresolved demo items:
  - **TROD-51** "Refund over policy limit: $720 Enterprise account" (status Check order and amount)
  - **TROD-52** "Vendor payment exception" (Task, status Received)
- **Team before each transition** (BL-01 7653265181): in the changelogs of all 50 resolved cases (247 histories, `bulkfetch` on `status` + Team), the Team change comes in its own history before the status change, every time.
- **Lookup before create:** the existing global status **Done** (10002) was reused, not duplicated. It is therefore not among the recorded objects, and "Remove" leaves it in place.
- **Gate:** `forge logs -e development --since 30m | grep -c '"sample-seed"'` → 5 (consumer lines log `"step":"sample-seed"` through the allow-listed logger).

![Ready](../screenshots/m2-04-ready.jpg)

## AC 6: killed mid-run, resumed, exactly 50 with no duplicate index

The consumer function's timeout was cut for a temporary development deploy (manifest not committed),
so the platform **killed the seeding invocation mid-run**:

| Run | Kills | What happened | Result |
|---|---|---|---|
| Timeout 20 s | 1 (`Function timed out. Limit of 20.00 seconds`, 02:28:41) | Forge redelivered the `{projectId}` event; the consumer continued from the recorded claims and steps | 52/52 at 02:29:04 |
| Timeout 5 s | 5 (02:40:23, 02:40:38, 02:41:05, 02:42:02, 02:43:19, backing off) | The page showed "Creating sample cases: 43 of 52" between kills; the 300 s timeout was redeployed; the next redelivery finished the run | 52/52 at 02:48:36 |

After each run: **50** resolved, **52** issues, **52 distinct** `trodden.seed.index`, and the same two demo items open.

**Not exercised live: the Resume button.** Forge redelivered the event after every kill, so the run never stayed stopped long enough (5 min) to show "Creating the sample stopped". The Resume path (stall → failed → Resume, generation bump, claims taken over, a transition made before a crash not repeated) is covered by the tests in `src/handlers/consumers/sample-seed.test.ts`.

![Seeding between kills](../screenshots/m2-04-seeding.jpg)

## AC 7: Remove, then load again

"Remove sample" deleted **16 recorded objects**: the project, 3 fields, the issue type screen scheme, the screen scheme, the screen, the work type, the issue type scheme, 5 statuses, the workflow and the workflow scheme. Afterwards:

- `GET /project/TROD` → 404
- the 3 field IDs → 0 matches
- the 5 created statuses → 404
- the workflow → 0 matches; the scheme and work type → 404
- the screen and issue type scheme → 0
- field configuration schemes and field configurations: 14 and 15 before, 14 and 15 after. The business template creates none per project, which closes BL-01 7656027871.

**Found live:** deleting a project with 52 items takes Jira longer than the 10 s call timeout. The project was deleted anyway, but the first removal stopped with "Jira returned an error". Fixed in this PR:
- a timeout during removal requeues after 15 s, since every delete is idempotent and the retry sees 404
- the consumer's app calls get a 30 s timeout

"Try removing again" then finished.

The second "Load sample" took the freed key **TROD** (new project ID). TROD2 is used only when TROD is held by another project; that path is covered offline in `resolvers/sample.test.ts`.

## AC 8: uninstall and reinstall (development), then Adopt or Delete

1. **Adopt:** `forge uninstall` and `forge install` (development) with a ready sample. The page showed **"Sample found from a previous install: Project TROD…"** with "Use this sample" and "Delete it". "Use this sample" went straight to ready ("50 cases created"), and the project still held 52 issues, so no new issues were created.
2. **Delete it:** uninstalled and reinstalled again. "Delete it" → "Delete project TROD?" → "Delete TROD" removed all 16 recorded objects, and the page then showed "Sample removed".

![Previous install](../screenshots/m2-04-previous.jpg)

**Found live (BL-01 7664682014, owner M1-01):** after the second reinstall, the install trigger logged `migrations ready, applied: []` in **0 ms**. A warm container's memoised `ensureMigrated` answered for the new installation, so its fresh SQL had no tables (`SQL_EXECUTION_ERROR` on `sample` and `run`) until a redeploy brought cold containers.

## Calls recorded for the first time (BL-01 7656027564)

`fixtures/sample-schema/M2-04-*.json`: context options, screen tab fields, issue type scheme mapping, workflow scheme by project (`workflowScheme.id` is a number), the `trodden.sample` project property, `search/jql` with `properties`, and `GET /issue/{id}?fields=status`. They are replayed in `src/adapters/jira/admin.test.ts`. They were recorded through the admin's browser session (same REST shapes as asApp) and scrubbed of host, cloud ID and account IDs.

## State left on the dev site

A ready sample, **TROD** (project 10220), for M2-GATE.
