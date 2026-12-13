# Teamwork Graph fixtures (M0-06)

Real responses recorded on the dev site on 2026-12-13 (UTC). Each one came from the spike
`spikes/teamwork-graph/` web trigger, running asApp with `@forge/teamwork-graph` 5.4.2. What they show
is written up in [`docs/evidence/teamwork-graph.md`](../../docs/evidence/teamwork-graph.md).

## Shape

Each probe file is `{op, mode: "asApp", at, ms, error, result: {request, response}}`:
- `request` is exactly what was passed to the SDK method
- `response` is the SDK's return value. `originalError` is serialised with its own properties: `status`, `responseBody`, `traceId`

`connection-change.created.json` is `{op: "conn", result: {events: [{receivedAt, payload, context}]}}`,
the `onConnectionChange` arguments as stored in KVS.

## Scrubbing

Placeholders are consistent across files.

| Real value | Placeholder |
|---|---|
| Hostname | `example.atlassian.net` |
| Cloud ID | `cloud-01` |
| Connection ID | `connection-01` |
| Installation ID | `installation-01` |
| Workspace ID | `workspace-01` |
| App ID | `app-01` |
| App key | `app-key-01` |
| Owner's account ID | `acc-owner` |
| Atlassian group the owner is in | `group-in-01` |
| Atlassian group the owner is not in | `group-out-01` |
| Other UUIDs (third-party group ARI parts, extension ID) | `id-NN` |

Connector-side IDs (`spike-user-owner`, `spike-group-in`, `twg-spike-*`) and the fictional
`spike-owner@example.com` are the spike's own values. Scrubber: `spikes/teamwork-graph/scripts/write_fixtures.py`.

## Files

| File | Proves |
|---|---|
| `connection-change.created.json` | `onConnectionChange` payload and context when the admin connects |
| `connection-change.deleted.json` | The same event with `action: "DELETED"` when the admin disconnects |
| `G1-setObjects-user.json` | `setObjects` with a `USER` (`atlassianAccountId`) principal: accepted, `thirdPartyAri` |
| `G2-setObjects-usn2.json`, `G2-get-before.json`, `G2-get-after.json` | Upsert by `externalId`: USN 1 → 2, one object |
| `G2-setObjects-stale-usn1.json`, `G2-get-after-stale.json` | A lower USN is "accepted" but ignored |
| `G3-*.json` (one per principal form) | Which principal shapes the API accepts; `G3-container-project.json` is the rejection body |
| `G3-external-1..4-*.json` | `setUsers` → `mapUsers` → `setGroups` → `getGroupByExternalId` for a connector-side group |
| `G4-setObjects-group-not-member.json` | The document hidden from the owner (group they are not in) |
| `G5-index-status-g1-not-indexed.json`, `G5-index-status-g1-indexed.json` | `getObjectIndexStatusByExternalId` before and after indexing |
| `G5-index-poll-timeline.json` | Every index-status poll, with write times |
| `G7-deleteObjectsByExternalId.json`, `G7-delete-unknown-id.json` | Delete, and delete of an ID that never existed (both `success: true`) |
| `G7-get-after-delete*.json`, `G7-index-*.json` | Object gone at once; index status after delete (one cached `INDEXED`) |
| `G8-no-connection-empty-id.json`, `G8-no-connection-made-up-id.json` | The 400 errors with no valid connection |
| `G8-after-disconnect-old-id.json`, `-get-group.json`, `-delete.json` | Every call with the old connection ID after disconnect: 400 `Connection not found` |
