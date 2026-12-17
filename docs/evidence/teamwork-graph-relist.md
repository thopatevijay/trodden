# Evidence: Teamwork Graph re-list only on an access change (M4-11, ADR-0034)

- **App version:** 12.27.0 (development), deployed 2026-12-17 03:07 UTC from branch `feat/m4-11-twg-relist-on-change-17-12-2026`
- **Site:** the dev site
- **Procedures:** TROD v2 (sample, project 10265) and TRODJR Task v1 (project 10214). Both published (`done`), Teamwork Graph connected.
- **Passes:** the hourly trigger fired at :48 past the hour on this deploy.
- **Source:** every number below is from `forge logs -e development` (`jira_call` and `reconcile` lines). Points are derived (ADR-0020): 1 per call + 1 per object + 2 per user object. "With authors" also counts account IDs embedded in the answer (here, role actors and the project lead).

## As the app: every signal read is allowed

The first pass on 12.27.0 (03:48 UTC, `rec-52fe3ede-…`) made each new read as the app, and each returned 200:
- `GET /project/{id}/role/{roleId}`: TROD's roles 10002, 10003 and 10186, and TRODJR's 10003 and 10186
- `GET /applicationrole`: 4 roles, read once for both versions

The issue security read returned 404 (none), as before. The pass logged no `signal_failed` line.

## The passes

The Teamwork Graph part of each hourly run: the calls after the conformance sweep's `reconcile` line, under the same `runId`.

| Pass (UTC) | runId | What changed before it | Signals read | Skipped | Re-listed | `user/permission/search` calls (users) | Calls | Points, lean | Points, with authors | Enqueued |
|---|---|---|---|---|---|---|---|---|---|---|
| 03:48 | `rec-52fe3ede-60ee-454f-85b8-555f4fd8f98a` | first pass on 12.27.0: no stored signal | 2 | 0 | 2 | 2 (39, 39) | 14 | 183 | 237 | 0 |
| 04:48 | `rec-fcc69bfb-fe80-4f38-9e5c-5837f371b063` | nothing | 2 | 2 | 0 | **0** | 10 | 21 | 71 | 0 |
| 05:48 | `rec-d5fad1e1-4a1e-4cb8-90dc-c8c8ddba686d` | nothing | 2 | 2 | 0 | **0** | 10 | 21 | 71 | 0 |
| 06:48 | `rec-46185a6b-4746-488f-ba39-f18ec93769f3` | 05:51: one account added to TROD role 10186 | 2 | 1 (TRODJR) | 1 (TROD) | 1 (**40**) | 12 | 104 | 158 | 1 |
| 07:48 | `rec-0f268dad-aa9b-4e48-af66-324c5d2b7e1e` | 06:50: the account removed again | 2 | 1 (TRODJR) | 1 (TROD) | 1 (39) | 12 | 102 | 154 | 1 |

**Two no-change passes make no user search:** the 04:48 and 05:48 passes read only the signal. Each made 10 calls for 2 versions:
- per version: the permission scheme (2 points), issue security (404, 1 point) and each granting role (2 points each lean; 2 more per user actor with authors)
- once for both versions: `/applicationrole` (5 points)

No project read and no `user/permission/search`.

## The access change

**The change:** at 05:51:13 UTC, the site admin added one active account to the sample project's role 10186 (`atlassian-member-role`, which holds BROWSE in the sample's scheme). The account has no product access, so it was not in the BROWSE list. `POST /rest/api/3/project/10265/role/10186` returned 200. The role then had one actor (recorded: `fixtures/jira/M4-11-role-member-added.json`), and `user/permission/search` for TROD listed 40 accounts instead of 39. P-18 test principals don't exist on this site, so this account stood in for a test user.

**The 06:48 pass:**
- TROD's signal changed, so TROD was re-listed: `user_search` returned 40 users (81 points).
- TRODJR's signal was unchanged, so TRODJR was skipped.
- The new audience differed from the published one, so the sweep enqueued TROD v2 (`enqueued: 1`).

**The republish:**
- `twg_publish` for TROD v2 (version `eba658f6-4a69-405b-8453-5515d851e40e`, `pub-3cccabb6-77bb-4a97-84f8-6e2fe820933f`, 06:48:44 UTC) read the audience again (`user_search` 40 users). Its outcome was `done`, not `duplicate`.
- The consumer returns `duplicate` without writing when the audience fingerprint (the sorted account IDs) is unchanged. So `done` means the document was upserted with the new principals: 40 listed accounts, and the 17 human accounts among them became `USER` principals, up from 16.

## Revert

At 06:50:44 UTC the account was removed from role 10186 (`DELETE` returned 204). The role has no actors again, and `user/permission/search` lists 39 accounts.

The 07:48 pass re-listed TROD (`user_search` 39 users) and enqueued it. `twg_publish` (`pub-7ea34330-d62b-44f3-917f-64715342db2d`, 07:48:44 UTC) returned `done`, so the document went back to the original 16 human principals. TRODJR was skipped. The dev site is in its starting state: TROD v2 and TRODJR Task v1 published, Teamwork Graph connected.

## What the numbers mean for points

Per version per pass, from the measured no-change pass:
- **Skip:** 21 / 2 = 10.5 points lean, 71 / 2 = 35.5 with authors. That includes half of the shared `/applicationrole` read.
- **Re-list, extra:** 104 − 21 = 83 lean and 158 − 71 = 87 with authors. That is the project read plus the user search of 40 accounts.
- **Before (12.6.0):** 84 lean and 86 with authors per re-listed version, every hour.

The role actors dominate the with-authors reading: TROD's add-on access role lists 12 app accounts (24 points), TRODJR's lists 12 more. ADR-0020's "Measured after the Teamwork Graph re-list change" section turns these into per-site figures, including the backstop's daily re-list.
