# Jira REST fixtures (M0-03)

Recorded on **2026-12-12** from the dev site by the throwaway spike `spikes/jira-rest/` and
scrubbed by `spikes/jira-rest/scripts/write_fixtures.py`:
- the cloud ID → `REDACTED-CLOUD-ID`; hosts → `example.atlassian.net`
- account IDs → `acc-01`, `acc-02`, … (consistent across files, raw and URL-encoded); emails → `REDACTED-EMAIL`; display names → `User acc-NN`
- pagination cursors (`nextPageToken`) → `npt-01`, `npt-02`, … consistently, so a page's request token matches the previous page's response
- avatars, time zones, `set-cookie`, `report-to` and `nel` are dropped

Each file is `{recorded, request: {method, path, body?}, status, headers, body}`. The data is
project `TRODJR` (id 10214, kanban, issue type Task 10002, Team field `customfield_10888`): 60
issues seeded through the API. See `docs/evidence/jira-points.md`.

| File | Mode | What it proves |
|---|---|---|
| `P1-search-max50-page1.json`, `P1-search-max50-page2.json` | asApp | `GET /search/jql` (Done, `ORDER BY resolutiondate DESC`, `fields=status,resolutiondate,issuetype,<team>`) pages at 50: 50 issues + `nextPageToken`, then 10 with `isLast: true` |
| `P1-search-max100.json`, `P1-search-max5000.json` | asApp | all 60 in one page; `resolutiondate` set on every Done issue |
| `P1-search-site-cap.json` | asApp | site-wide query asking for 5000 returns **100** and a token: the page-size cap |
| `P2-bulkfetch-status-default.json` | asApp | **the full 60-issue changelog** (`fieldIds: ["status"]`, 342 histories, one page): the file mining tests replay |
| `P2-bulkfetch-status-max10000.json` | asApp | same with `maxResults: 10000` |
| `P2-bulkfetch-wide-default.json`, `P2-bulkfetch-wide-max10000.json` | asApp | `fieldIds: [status, assignee, customfield_10888]`: 672 histories (342 status, 300 Team, 30 assignee `acc-03 → null`); Team is its own history, set before each transition |
| `P2-bulkfetch-status-max100-page1..4.json` | asApp | `maxResults` counts **histories**: 100/100/100/42, chained by `nextPageToken` |
| `P3-changelog-TRODJR-{1,2,11}.json` | asApp | per-issue fallback `GET /issue/{key}/changelog`: `{values, startAt, maxResults, total, isLast}` |
| `P4-comments-endpoint.json`, `P4-search-fields-comment.json` | asApp | comments via `/issue/{key}/comment` vs `fields=comment` in search |
| `P5-permissions-check-granted.json` | **asUser** | `POST /permissions/check`: BROWSE on [TRODJR 10214, DESIGN 10016, a no-Browse project 10215] → `[10016, 10214]`; ADMINISTER_PROJECTS on [10214] → `[]` |
| `P5-permissions-check-denied.json` | **asUser** | BROWSE on 3 projects whose permission scheme grants nothing → `[]`; ADMINISTER_PROJECTS → `[]` (a genuine denial for the site admin) |
| `P5-permissions-check-over-1000.json` | asUser | 1001 project IDs → **400** "Cannot check more than 1000 projects at a time" |
| `permissions-check-granted.json`, `permissions-check-denied.json` | **asUser** | the P5 granted/denied recordings plus `response: {status, body}`, the shape M1-05 replays |
| `P6-mypermissions-browse-{granted,denied}.json` | asUser | single-project fallback: `havePermission` true / false |
| `P7-project-without-browse-as-site-admin.json` | asUser | **`GET /project/{key}` returns 200 to a site admin without Browse**: not a visibility check |
| `P7-issue-in-project-without-browse.json`, `P7-issue-nonexistent.json` | asUser | both 404 with the same body: "Issue does not exist or you do not have permission to see it." |
| `P8-statuses-search.json`, `P8-fields.json` | asApp | ID → name resolution for statuses and fields (ADR-0024) |
| `P9-burst-120.json` | asApp | 120 parallel GETs: all 200, no 429; `remaining` and `ms` per call; headers of the lowest-remaining response |

The no-Browse projects (`TRODJRX`, `TRODJRY`, `TRODJRZ`, ids 10215–10217) and their permission
scheme were deleted after recording. `TRODJR` is kept on the dev site for M1-03.
| `M1-03-project-statuses.json` | **asUser** | recorded by M1-03 (2026-12-12): `GET /project/10214/statuses`, every issue type's statuses `{id, name, statusCategory}` (trimmed to the fields read). Status names resolved when read, as the viewer (ADR-0024), with `read:jira-work` only |
| `M2-07-issue-bulkfetch-as-user.json` | **asUser** | recorded by M2-07 (2026-12-12) through the spike's `evidence` op: `POST /issue/bulkfetch` `fields: [summary]` on TRODJR-60/59/58 plus `99999999`: 3 issues; **a non-existent ID is simply absent** (`issueErrors: []`) |
| `M2-07-issue-bulkfetch-as-app.json` | asApp | the same plus TRODJR-57 (`66480`): 4 issues, `99999999` absent. Replayed with the user recording, TRODJR-57 models an issue the app finds but the user is not shown |
| `M2-08-user-assignable-search.json`, `M2-08-user-assignable-search-empty.json` | **asUser** | recorded by M2-08 (2026-12-13) through the spike's `usersearch` op: `GET /user/assignable/search?project=TRODJR` returns 10 accounts, **2 of them `accountType: "app"`** (the picker must drop them); a query matching nobody returns `[]` (needs `read:jira-user`) |
| `issue-TRODJR-5.json` | **asUser** (derived) | added by M2-09 (2026-12-13): `GET /issue/TRODJR-5?fields=project,issuetype` → 200. **Not a live recording**: assembled from the recorded P1 issue (id, key, issuetype verbatim) and the TRODJR project ID/key; the live as-user recording is pending (DEV_SITE). The 404 case is the recorded P7 pair |
| `field-search-ids.json` | **asUser** | live recording, 2026-12-15 (re-measure of the points perf fix, ADR-0020 design response to M3-11; app 12.3.0): `GET /field/search?id=customfield_10071&id=customfield_10072&id=customfield_10888&maxResults=3` → 200, 3 values, in server order. Recorded in the site owner's same-origin session; no rate-limit headers are exposed there, so only `content-type` is kept. Nothing to scrub (no account IDs, emails, names or hosts). The live shape has no `key` and adds `typeDisplayName`, `areOptionsSupported`, `isOptionsCountOverLimit`, `translatedName`, `translatedDescription`. It replaces the earlier file derived from the OpenAPI spec and `P8-fields.json` |
