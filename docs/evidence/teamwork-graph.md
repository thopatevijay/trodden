# Evidence: Teamwork Graph connector (M0-06)

Measured on the dev site on 2026-12-13 (UTC) with the throwaway spike `spikes/teamwork-graph/` (app
`trodden-spike-twg`, development environment, `@forge/teamwork-graph` 5.4.2, Forge CLI 16.1.0). Every
call ran asApp from a web trigger. Fixtures are in `fixtures/teamwork-graph/` (scrubbed; see its
README). Screenshots are in `docs/recon/teamwork-graph/` (gitignored).

The site had no Teamwork Graph EAP enrolment or allowlist request. The connector module deployed,
the connection was created from the admin UI, objects were written and indexed, and they showed up in
Rovo search. That is the only evidence we have for BL-01 7655247381 (Q2): **no allowlist was needed
on this site**. Whether a judge's site behaves the same is still unknown.

## Summary

| Question | Answer | Fixture |
|---|---|---|
| Connection | Created by a site admin in Atlassian Administration. `onConnectionChange` fires with `action: "CREATED"` and `connectionId`; on Disconnect, `action: "DELETED"` | `connection-change.created.json`, `connection-change.deleted.json` |
| Accepted principal types | API accepts `USER` (`atlassianAccountId`), `GROUP` (**any string**), `EVERYONE`, `ATLASSIAN_WORKSPACE`. `CONTAINER` is rejected without a `containerKey` | `G1-*`, `G3-*` |
| Principals that **grant** visibility in Rovo search | `USER` by Atlassian account ID; `EVERYONE`; `ATLASSIAN_WORKSPACE`; `GROUP` whose `id` is a **connector-side group** (`setGroups`) with the user as a mapped member | `G3-*`, screenshots 02–05 |
| Principals that do **not** grant visibility | `GROUP` with an **Atlassian group ID** or **group ARI**, even with the searcher in that group; a made-up `projectRole:10002`; an empty connector group | `G3-group-atlassian-*`, `G3-project-role-as-group`, `G3-group-external-empty` |
| Upsert | Same `externalId` + higher `updateSequenceNumber` replaces the object (one object, USN 2). A **lower** USN is reported `accepted` but ignored | `G2-*` |
| Time to indexed | **Indexed by the first poll after the write, ≤ 2.6 min** (write 02:14:32Z, `NOT_INDEXED` 02:15:03Z, `INDEXED` 02:17:05Z). Two later documents (written 02:48Z): ≤ 3.2 and ≤ 4.2 min, so plan for up to ~5 min | `G5-*` |
| Rovo search G1 / G4 | G1 ("Quillfeather…", `USER` principal): **found**. G4 ("Marrowpine…", a group the searcher is not in): **not found** | screenshots 03, 04 |
| Delete | `deleteObjectsByExternalId` → `{success: true}`; `get` returns `object: null` at once; gone from Rovo search within ~4 min. Unknown IDs also return `success: true` (idempotent) | `G7-*`, screenshots 06–08 |
| Not connected | **400**: with no connection ID, `ConnectionId is required and must be valid`; with an unknown or disconnected ID, `Connection not found` | `G8-*` |

## Admin connection click path (judges' guide input)

The site admin does this once per installation, after installing the app:

1. Open **Atlassian Administration** (admin.atlassian.com). If there is more than one organisation,
   choose the site's organisation (**Select**).
2. In the left sidebar, open **Apps** → **Sites** → the site name. This opens **Site settings**.
3. Select **Connected apps**. The list shows the app (development installs carry a **DEV** badge).
4. On the app's row, select **View app details**.
5. Open the **Connections** tab. It has two sections: **App connections** (Jira: Connected) and
   **Teamwork Graph connectors**.
6. Under **Teamwork Graph connectors**, the connector row (here "Trodden spike procedures") shows
   **NOT CONNECTED**. Select **Connect**. The connector declares no configuration form, so there
   is nothing to fill in; the app receives `onConnectionChange` with `action: "CREATED"`.
7. To remove it: the same row → **…** → **Disconnect** → confirm (see "Disconnect" below).

Screenshot 01 shows step 6 before connecting. The direct URL pattern is
`https://admin.atlassian.com/s/<cloudId>/user-connected-apps/<app key>/connections?product=jira`.

## Connection payload

`onConnectionChange` receives `(payload, context)`:

- `payload`: `{action: "CREATED", connectionId, name, configProperties: {connectorName,
  connectorType: "forge-connector-ari:…/static/<module key>", flowName: "SaveConfig"}, context:
  {cloudId, moduleKey, userAccess: {enabled: false}}}`
- `context`: `{installContext: "ari:cloud:jira::site/<cloudId>", installation: {ari: {installationId},
  contexts: [{cloudId, workspaceId, resourceOwner: "jira"}]}}`
- `connectionId` has the shape `<uuid>:<uuid>`. Every `graph.*` call needs it, so the app must store it
  (KVS) when the event arrives.

## Principals (G3, G4, G6)

`setObjects` validates the shape, not the meaning, of principals. In 5.4.2 a `Principal` is
`{type: 'USER' | 'GROUP' | 'EVERYONE' | 'ATLASSIAN_WORKSPACE' | 'CONTAINER', id?, atlassianAccountId?}`.

| Document (`G3-…` unless noted) | Principals | API | Rovo search as the owner |
|---|---|---|---|
| G1 Quillfeather | `USER` `atlassianAccountId` = owner | accepted | **found** |
| `user-and-group` | `USER` owner + `GROUP` Atlassian group ID | accepted | **found** (through `USER`) |
| `everyone` | `EVERYONE` | accepted | **found** |
| `workspace` | `ATLASSIAN_WORKSPACE` | accepted | **found** |
| `group-atlassian-id` | `GROUP` `id` = Atlassian group ID (owner is a member) | accepted | **not found** |
| `group-atlassian-ari` | `GROUP` `id` = `ari:cloud:identity::group/<id>` (owner is a member) | accepted | **not found** |
| `project-role-as-group` | `GROUP` `id` = `projectRole:10002` | accepted | **not found** |
| `group-external-member` | `GROUP` `id` = connector group `spike-group-in` (member: connector user mapped to the owner) | accepted | **found** |
| `group-external-empty` | `GROUP` `id` = connector group with no members | accepted | **not found** |
| `container-project` | `CONTAINER` `id` = project ID | **rejected**: `'[0].containerKey' is required for entity with container permissions` | — |
| G4 Marrowpine | `GROUP` `id` = Atlassian group the owner is **not** in | accepted | **not found** |

The connector group took three calls (`G3-external-1..4`):

1. `setUsers` with an external user. `emails` is required, so the spike used a fictional address
2. `mapUsers` with `directMappings: [{externalId, accountId, updateSequenceNumber, updatedAt}]`
3. `setGroups` with `members: [{externalId, type: "USER"}]`

`getGroupByExternalId` returns `id: ari:cloud:identity::third-party-group/…`.

**Conclusion for ADR-0025:** "principals are the groups and project roles that grant BROWSE_PROJECTS"
cannot be implemented by passing Jira group IDs or role IDs. They are accepted and silently grant
nothing, so the procedure is hidden from everyone. There are two working options:

1. **Connector-side groups.** For each BROWSE grant, `setGroups` a connector group whose members are
   the grant's users (Jira group members and role actors, expanded), each `setUsers` + `mapUsers` to
   their account ID. This has to be kept in sync as membership changes.
2. **`USER` principals.** List the account IDs that hold BROWSE on the project directly on the
   document. This is simpler, but the object grows with the user count, and it has to be republished
   when access changes.

`EVERYONE` / `ATLASSIAN_WORKSPACE` would be too broad (they leak to every searcher). ADR-0025 needs an
amendment before M3-06 (BL-01 entry logged). This ticket does not edit the ADR.

Pitfall: because `GROUP` accepts any string, a wrong ID fails **closed** (hidden), never with an
error. M3-06 should check visibility in its own tests, not only `accepted`.

## Upsert (G2)

| Step | USN | Result | Stored object |
|---|---|---|---|
| G1 | 1 | accepted | USN 1, revision 1 |
| G2 | 2, text changed | accepted | **USN 2, revision 2**; one object under the external ID |
| Resend USN 1 | 1 | accepted | still USN 2, revision 2. The stale write is ignored silently |

The accepted result carries a `thirdPartyAri`: `ari:third-party:<app key>.<module key>::document/<externalId>`.
`getObjectByExternalId` returns the stored object without `lastUpdatedAt`.

## Index status (G5)

`getObjectIndexStatusByExternalId` returns
`{success, objectType, externalId, entityId, status: INDEXED|NOT_INDEXED|UNKNOWN|UNSUPPORTED_ENTITY, checkedAt, lastIndexedModifiedDate?}`.

| Document | Written (UTC) | NOT_INDEXED seen | INDEXED first seen |
|---|---|---|---|
| G1 (USN 2) | 02:14:32 | 02:15:01 | 02:17:05 |
| G3 `group-atlassian-id` | 02:14:44 | 02:15:03 | 02:17:07 |
| G4 | 02:14:59 | 02:15:02 | 02:17:06 |
| G3 `group-external-empty` | 02:48:17 | 02:50:27 | 02:51:29 |
| G3 `group-external-member` | 02:48:16 | 02:51:28 | 02:52:30 |

All stayed `INDEXED` for the full 30 min. ECO-1679 ("stuck at 0 objects") did **not** occur here. A
status UI can expect "indexing" for 2–5 minutes. The result is cached for about a minute; it can still
say `INDEXED` (with the old `checkedAt`) right after a delete. `lastIndexedModifiedDate` is the
document's `lastUpdatedAt`, not the index time.

## Delete (G7)

`deleteObjectsByExternalId({objectType: "atlassian:document", externalIds: [10 IDs], connectionId})`
returned `{success: true}` with no per-ID results. Immediately after:

- `getObjectByExternalId` returned `{success: true, object: null}`, and the index status was `NOT_INDEXED`
- In Rovo search, G1 was gone after ~1 min and all ten documents after ~4 min (screenshots 06–08)
- Deleting an ID that never existed also returns `{success: true}`, so uninstall purge (M3-07) can
  replay deletes safely

## Not connected (G8)

| Case | Result |
|---|---|
| No connection yet, `connectionId: ""` | 400 `ConnectionId is required and must be valid` |
| A made-up `connectionId` | 400 `Connection not found` (took 7.6 s) |
| After the admin disconnects, the old `connectionId` | 400 `Connection not found` for `setObjects`, `getGroupByExternalId` and `deleteObjectsByExternalId` alike |

SDK shape: `{success: false, error: "Failed to set objects: Bad Request - <message> (Trace ID: …)",
originalError: {name: "ForgeTeamWorkGraphAPIError", code: "API_ERROR", status: 400, responseBody:
{message, code: 400}, traceId}}`. The SDK does not throw. The "Not connected" state is
`success === false && originalError.status === 400` with either message, or simply no stored
`connectionId`.

## Disconnect

Done on 2026-12-13 05:03Z from the same Connections tab:

1. On the connector row (status **CONNECTED**, actions **Update** and **…**), open the **…** menu
2. Select **Disconnect**
3. The confirmation dialog "Disconnect Trodden spike procedures" says that disconnecting stops data
   syncing, and that **all data associated with this connector will be deleted** in line with
   Atlassian's data guidelines. It also says the action applies only to that connector, and that
   Uninstall removes the app and all its data
4. Confirm with **Disconnect**

Result:

- The row returns to **NOT CONNECTED** with **Connect** (screenshots 09–11)
- The app receives `onConnectionChange` with `action: "DELETED"` and the same `connectionId`
  (`connection-change.deleted.json`)
- After that, every call with the old ID fails with 400 `Connection not found`. The app cannot purge
  after a disconnect, but Atlassian deletes the connector's data itself
- On `DELETED`, the app should drop its stored `connectionId` and show "Not connected"
- A reconnect issues a new `CREATED` event
- The spike app was then uninstalled: `forge install list -e development` shows "No installations
  found in the development environment"

## Licence (BL-01 7652132177)

`@forge/teamwork-graph` 5.4.2's `package.json` says `"license": "UNLICENSED"`, but its `LICENSE.txt`
is byte-identical to `@forge/api` 8.6.0's (`diff` empty): use is permitted under the Atlassian
Developer Terms. `@forge/api` and `@forge/kvs` label the same text `SEE LICENSE IN LICENSE.txt`. The
package is Atlassian's own Forge SDK, distributed for Forge apps, under the same terms as every other
`@forge/*` package the app already ships. So the field is a labelling difference, not a missing
licence; there is nothing extra to honour beyond the Developer Terms the app already accepts.

## Not done

- **Rovo Chat** was not tried for G1/G4 (the ticket asked for search and chat). The site bills Rovo
  usage, and the session ran with no LLM spend; search alone answers the visibility question.
- **Project roles:** there is no principal type for them. They have to be expanded to users
  (option 1 or 2 above).

## M3-06: Trodden's own publication (drafted offline 2026-12-14; live 2026-12-15)

The product publishes each procedure's current version as one `atlassian:document` (connector
`trodden-procedures`, "Trodden procedures"). Principals are one `USER` per account that holds BROWSE
(ADR-0025 amended). Everything below the line "Live results" still needs a run on the dev site. This
section was drafted offline on 2026-12-14; the live results below were added on 2026-12-15.

### Connecting Trodden (site admin, once per installation)

1. Atlassian Administration → (organisation) → **Apps** → **Sites** → the site → **Connected apps**.
2. On **Trodden**, select **View app details** → **Connections** tab.
3. Under **Teamwork Graph connectors**, the row **Trodden procedures** shows NOT CONNECTED. Select
   **Connect**. There is no form.
4. Trodden receives `onConnectionChange` (`CREATED`), stores the connection ID, and enqueues every
   current version that isn't published yet. The hourly sweep also catches any it missed.

The path follows the spike's recorded click path above. The owner connected it on 2026-12-15 by this path (Connected apps → Trodden [DEV] → Connections → Trodden procedures → Connect); the row then shows CONNECTED.

### Status values (`version.twg_status` + `twg_reason`)

| Shown on history | Meaning | Columns |
|---|---|---|
| Published | done: upserted with the current audience | `done`, `audience:<fingerprint>` |
| Publishing | pending: approved or Retry pressed, not processed yet | `pending`, NULL |
| Not connected | not_connected: no connection ID stored, or the SDK answered 400 "Connection not found" / "ConnectionId is required" | `not_published`, `not_connected` |
| Not published: {reason} | unpublishable: `anyone`, `issue_security`, `role_on_issue`, `unknown_holder`, `too_many_users` | `not_published`, `unpublishable:<reason>:<fingerprint>` |
| Couldn't publish | failed: 429, 5xx, timeout or rejection; requeued once, then the hourly sweep retries | `failed`, `<code>` |
| Not published: the procedure is retired | the object was deleted | `not_published`, `retired` |

### Offline proof (fixtures)

- Principals: the recorded sample-project scheme (`fixtures/sample-schema/BL01-admin-role-before.json`) maps to 16 `USER` principals (with the 2026-12-15 user recording). The user list is the live recording on TROD (`fixtures/jira/M3-06-user-permission-search.json`, 2026-12-15): 39 accounts, 16 humans kept, 23 app accounts dropped.
- No connection: the recorded G8 response gives `not_connected` without throwing. With no stored ID, no call is made.
- Upsert: the recorded G1 response gives `done`. v2 reuses `externalId` = procedure ID with a higher `updateSequenceNumber` (M0-06 G2: that replaces the object).

### Live results (dev site)

- [x] Before connecting: history shows "Not connected" and "Not connected: how to connect". **PASS, 2026-12-15 07:18 UTC**, dev build 12.0.0 (the major version with the object scopes and `graph:connector`; `forge install --upgrade` needed no browser consent).
  - The existing TROD v1 ("Refund over policy limit", approved 2026-12-14) was shown, not a new approval. It had been approved before the build, so it stayed "Publishing" (pending) until the first hourly sweep after the upgrade.
  - Log: `reconcile sweep=teamwork-graph outcome=done enqueued=3`, then `twg_publish outcome=not_connected jiraCalls=4` for TROD's procedure (`ffa6956c-…`).
  - Its metered Jira reads as the app: `issuesecuritylevelscheme` 404 (no scheme; read as "none"), `permissionscheme` 200, `project` 200, `user/permission/search` 200 with 39 user objects (79 derived points).
  - History then showed the "Not connected" chip on the v1 row and in the detail, the "Not connected: how to connect" disclosure (3 steps), and "Retry publishing". Screenshot: `docs/screenshots/m3-06-history-not-connected.jpg`.
  - The other 2 procedures in the sweep wrote `failed` / `jira_not_found`: `GET /project/{id}` returns 404 as the app (BL-01).
- [x] After the owner connects (P-17): **PASS, 2026-12-15.** The owner connected "Trodden procedures" on the DEV installation (12.x).
  - `onConnectionChange` fired at 09:54:57 UTC: `twg_connection action=CREATED outcome=stored enqueued=3`. No Retry was needed.
  - 09:55:00: `twg_publish outcome=done status=done versionN=1 jiraCalls=8` for TROD's procedure (`ffa6956c-…`, version `15c3e6c3-…`). History shows **Published** (`docs/screenshots/m3-06-history-published.jpg`).
  - **Search text:** `Refund over policy limit (v1)`, typed into Jira's search as the owner (site admin, BROWSE on TROD), which opens Rovo Search.
  - **Time to found:** about 1.5 min (published at 09:55:01, found on the first search at about 09:56:30). The result was the first one: "Refund over policy limit (v1) · Document", snippet "DATA: approved procedure v1 for "Refund over policy limit" (project TROD)", source **Trodden procedures (1)** (`docs/screenshots/m3-06-rovo-search-v1.jpg`).
  - **Principals:** 16 `USER` principals (the log line carries no principal count, so this is the tested `principals.ts` filter applied to the same call recorded at 09:59, which returned the same 39 accounts the app got) (`atlassianAccountId`), one per active `atlassian` account that holds BROWSE on TROD. `user/permission/search` returned 39 accounts as the app; the 23 `app` accounts are dropped. TROD's BROWSE grants are the application role, project roles 10002, 10003 and 10186, and one single-user grant (an app account). See `fixtures/jira/M3-06-*.json`.
- [x] A second user without BROWSE (P-18): **no second user available.** P-18 was not done: the dev site has no second group or user. The negative case rests on M0-06 G4 (a document whose principals exclude the viewer is not found) and on the principals being exactly the BROWSE holders.
- [x] Approve v2: **PASS, 2026-12-15.** v2 of "Refund over policy limit" was approved at 09:58:35 UTC from the newest drafted run (no LLM call).
  - 09:58:38: `twg_publish outcome=done status=done versionN=2` for the **same** procedure `ffa6956c-…` (externalId = procedure ID), version `3ed8e7e5-…`.
  - Rovo Search at 09:59:08 still showed "(v1)" (`docs/screenshots/m3-06-rovo-search-v1-before-reindex.jpg`).
  - At about 10:00:40 (about 2 min after the publish), searching `Refund over policy limit (v2)` showed "Refund over policy limit (v2) · Document · Updated 2 minutes ago", snippet "DATA: approved procedure v2 …", and the source count stayed **Trodden procedures (1)**. The object was replaced, not duplicated (`docs/screenshots/m3-06-rovo-search-v2.jpg`).
