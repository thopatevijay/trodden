# 0034. Teamwork Graph audience: re-list only on an access change

Status: accepted (2026-12-17, M4-11; owner decision on BL-01 7741898776 and 7790218580)

## Context

Since M3-06, the hourly reconciler's Teamwork Graph sweep re-lists the audience of every published version ([ADR-0025](0025-teamwork-graph-principals.md), amended). It reads the BROWSE grants, the issue security scheme and the project, then `GET /user/permission/search?permissions=BROWSE_PROJECTS`. The user search returns every account that can browse the project, at 2 points per account.

The re-measure on 2026-12-15 ([ADR-0020](0020-scaling-in-points.md), "Measured after the design response") found:
- About 84 points lean and 86 with authors per published version per hour. 79 of those points are the user search (39 accounts on the dev site).
- At 20 published procedures that is 41,280 points per site per day with authors: the largest term, and it grows with the site's users.

The owner decided on 2026-12-17 to re-list only when the access behind the list changes. Correctness stays as ADR-0025 states it: the principals mirror the project's BROWSE holders, so an access change must still republish.

## Decision

**The change signal is a fingerprint of the inputs Jira uses to list who can browse the project.** It is read as the app, before any re-list:

| Input | Read | Points per read, lean / with authors (recorded shapes) |
|---|---|---|
| BROWSE grants (type, parameter) | `GET /project/{id}/permissionscheme?expand=permissions` | 2 / 2 |
| Issue security scheme present | `GET /project/{id}/issuesecuritylevelscheme` (404 = none) | 1 / 1 |
| Actors of each project role that holds BROWSE | `GET /project/{id}/role/{roleId}` | 2 / 2 + 2 per user actor |
| Member total of each group that holds BROWSE, directly or as a role actor | `GET /group/member?groupId=…&maxResults=1` (`total`, active users only) | 2 / 4 |
| User count of each application role, when an `applicationRole` grant exists | `GET /applicationrole` (`userCount`), **once per pass** for all versions | 1 + roles / same |
| Project lead, when a `projectLead` grant exists | `GET /project/{id}` (`lead.accountId`) | 2 / 4 |

- A `user` grant needs no read: its account ID is in the grant.
- When the grants can't be mirrored (`schemeReason` is not null: anyone, issue security, on-issue roles, unknown holders), the signal is the grants and the issue-security flag only. No user list is read in that case today either.
- The fingerprint is sha-256 of a canonical text, 16 hex characters, like `twg_reason` (`src/domain/delivery/access-signal.ts`). It is pure: `src/domain` reads nothing. The adapter (`src/adapters/jira/access.ts`) makes the reads above.

**Re-list or skip, per version, decided purely from the stored record and the new signal:**
- no stored record (a new version, the first pass after this change, or a failed write) → re-list
- signal differs → re-list
- signal equal, and the last full re-list is `RELIST_BACKSTOP_MS` (24 h) old or more → re-list (backstop)
- otherwise → skip. A skipped version costs only the signal's points. No `user/permission/search` call is made.

A re-list re-reads the audience exactly as before (`resolveAudience`). The version is re-enqueued only when the audience differs from its `twg_reason` fingerprint, so a signal change that doesn't change the audience (for example an app account added to a role) republishes nothing.

**Staleness bound per change type** (the sweep runs hourly):

| Change | Seen by | Bound |
|---|---|---|
| Permission scheme edit, or a different scheme assigned: BROWSE grants added or removed | grants | next pass, ≤ 1 h |
| Issue security scheme added or removed | issue-security flag | ≤ 1 h |
| User or group added to or removed from a role that holds BROWSE | role actors | ≤ 1 h |
| Group that holds BROWSE (directly or in such a role) gains or loses a member | group `total` | ≤ 1 h |
| New user given product access (application-role grant) | `userCount` | ≤ 1 h |
| User deactivated: member of such a group, or counted in an application role | group `total` (active users only), `userCount` | ≤ 1 h |
| Project lead changed, with a `projectLead` grant | lead | ≤ 1 h |
| **Same-count swap** (one member in and one out of a group or application role within one hour) | not seen | **backstop, ≤ 25 h** |
| **User deactivated while named directly** (a `user` grant or a user role actor) | not seen | **backstop, ≤ 25 h** |

Why the 24 h backstop is acceptable under ADR-0025:
- Only the two rare cases above rely on it.
- A user who lost access keeps finding the procedure in Rovo search for at most 25 hours. They saw that content before. The document carries no decision-rule values (ADR-0025 published shape), and Rovo opens nothing in Jira for them: the link still checks BROWSE.
- A new user who gained access through a same-count swap sees the procedure up to 25 hours late. That fails closed.
- A shorter backstop costs about 81 points per version per extra re-list (dev site, 39 accounts) and grows with the site's users. `RELIST_BACKSTOP_MS` is one constant.

**Where the signal lives: Forge KVS, one key per version:** `twg:signal:<procedureId>:<versionN>` → `{ sig, at }`. `at` is the time of the last full re-list. The precedent is the reconciler watermark (ADR-0020 design response): a single key written by the one hourly trigger. No SQL row and no multi-statement transaction ([ADR-0004](0004-append-only-consistency.md)).
- The sweep reads the signal **before** the re-list. A change between the two reads leaves an older signal stored, so the next pass re-lists again (harmless).
- The key is written **only after the re-list and the enqueue both succeed**. A failed enqueue, a 429, a failed read or a failed KVS write leaves the old record (or none), so the next pass re-lists: the safe default.
- An unchanged skip writes nothing.
- A new version has a new key, so its first sweep re-lists once.

**Retry, `onConnectionChange` and a new approval are unchanged.** They enqueue `twg-publish`, which always reads a fresh audience (`resolveAudience`) and never consults the signal. Pending, failed and not-connected versions are still re-enqueued every hour without a signal read.

**Limits kept:** every read goes through the counting client (timeouts, 5xx backoff, a 429 → `RateLimited`). A 429 stops this hour's signal reads and re-lists, as before. Unpublished versions are still enqueued. Every call keeps its `jira_call` line. Queue messages stay `{ versionId }`.

**Cost per version per hour.** From the recorded shapes (`fixtures/jira/M4-11-*`, `M3-06-*`) and the points formula, for the sample's scheme (an application-role grant, three roles: one user actor, twelve app actors, none; one user grant):
- a skip: 9 points lean and 35 with authors per version (scheme 2, issue security 1, three roles 6 lean / 32 with authors), plus 5 per pass for `/applicationrole`
- a re-list: the skip plus the project and the user search, about 81 / 83 points more on the dev site

Per published version per day at a 24 h backstop: 24 × 9 + 81 = 297 lean and 24 × 35 + 83 = 923 with authors. Hourly re-listing cost 2,016 / 2,064. The role actors dominate the with-authors reading: the add-on access role lists one app account per installed app. ADR-0020's "Measured after the Teamwork Graph re-list change" section has the live figures.

## Alternatives rejected

- **Forge product events.** Verified in the Forge Jira events reference (last updated 2026-11-13): there is no event for permission-scheme or grant changes, project-role actors or group membership. `avi:jira:created|updated|deleted:user` and `avi:jira:updated:project` exist. They don't say what changed, they don't cover the three main cases, and each would need a new trigger module. They could narrow the backstop later.
- **The Jira audit log** (`GET /auditing/record?from=`) as one site-wide signal. It records role, group and scheme changes. But it needs Administer Jira as the app (not verified), the dev site logs about 94 "Project roles changed" records a day from seeding, and any group change anywhere would re-list every version.
- **Re-listing less often than hourly, with no signal** (for example every 6 h). It is simpler, but it leaves every change type stale for up to the interval. A signal makes the common changes ≤ 1 h.
- **Paging `user/permission/search` with a small page as a probe.** It returns no total, so it can't detect a change.
- **Storing the signal in SQL.** It needs an append-only table and a migration for a value that only the hourly trigger writes.

## Consequences

- The sweep's points no longer grow with the site's users on an hour with no change. The backstop re-list still does, once a day.
- Two rare change types can be stale for up to 25 hours (table above).
- The reconcile line for the sweep gains `signalled` (signals read) and `skipped` (versions skipped); `relisted` keeps its meaning (full re-lists).
- The points report scales the sweep per signalled version. It adds the backstop's daily re-list (or the measured change pass) to the per-site arithmetic, so the figure never assumes zero re-lists.
