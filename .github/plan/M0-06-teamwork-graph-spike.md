---
title: "M0-06 · Integration spike: Teamwork Graph connector (connection, principals, setObjects, Rovo search visibility)"
milestone: "M0 · Recon & Bootstrap"
labels: ["recon", "backend"]
blocked_by: ["M0-00"]
estimate: "3h"
resources: ["DEV_SITE"]
needs: ["P-01", "P-02", "P-04", "P-08", "P-11", "P-12", "P-13", "P-14", "P-17", "P-18"]
---

## Context

The Best Teamwork Graph integration bonus needs each approved procedure published as an
`atlassian:document` through `graph:connector` and `graph.setObjects`, with principals that mirror
who may browse the project ([ADR-0025](../../docs/adr/0025-teamwork-graph-principals.md)). Too broad
leaks a procedure through Rovo search; too narrow hides it. Open questions only a live site answers:

- Nothing is written until a site admin creates the **connection**; the `connectionId` arrives in the
  `onConnectionChange` payload.
- Which principal types `setObjects` accepts (user, group, project role?), since ADR-0025 mirrors
  BROWSE grants that are mostly groups and roles.
- Whether published documents become searchable in Rovo (open bug ECO-1679, "indexing stuck at 0
  objects"), and how long it takes.
- Upsert by `externalId` (ADR-0006), index status, and delete (for uninstall purge, ADR-0026).

Teamwork Graph is presented as **secondary** in the judges' guide; this spike tells M3-06 whether it
can be shown at all.

## Scope

Throwaway spike app in `spikes/teamwork-graph/` (own `manifest.yml`, `forge register` as
`trodden-spike-twg`; scopes `read:jira-work`, `storage:app`, `write:object:jira`, `read:object:jira`,
`delete:object:jira`; Jira-only, no `licensing`), with `graph:connector` (`objectTypes:
[atlassian:document]`, `datasource.onConnectionChange` → stores `connectionId` in KVS and logs the
payload), and a `webtrigger` that runs a named probe asApp and returns the raw result. Use
`@forge/teamwork-graph` at the version in `PROJECT.md` §4.

1. Deploy to `development`, install on `FORGE_DEV_SITE`.
2. **Owner** (site admin) creates the connection: Atlassian Administration → Apps → Sites → Connected
   apps → the app → Connections → Connect. The worker writes the exact path with screenshots, and
   records the `onConnectionChange` payload (scrubbed) as a fixture.
3. Probes:

| Probe | Call | Record |
|---|---|---|
| G1 | `setObjects` one document, `externalId` = a fictional procedure ID, principals = `USER` (the owner's account ID), markdown content of a fictional 6-step procedure | response |
| G2 | Same object, higher `updateSequenceNumber`, changed text | upsert works, no duplicate |
| G3 | Principal type `GROUP` (a group the owner is in), then project-role-like and "everyone"-like principals if the schema allows | accepted / rejected per type, error bodies |
| G4 | A document whose only principal is a group the owner is **not** in | used for the visibility check |
| G5 | `getObjectIndexStatusByExternalId` polled every 2 min for up to 30 min | time to indexed, or stuck |
| G6 | Rovo search and Rovo Chat in the browser (Chrome MCP or the owner) for the G1 title: found? and the G4 title: not found? | screenshots |
| G7 | `deleteObjectsByExternalId` for both, then re-search | purge works |
| G8 | `setObjects` with **no** connection (before step 2, or after the owner disconnects) | the error shape for the "Not connected" state |

4. Disconnect, uninstall the spike app.

## Out of scope

- The product publisher, principal mapping from permission schemes, Retry, sweep (M3-06)
- The financial-data policy question (M0-01, Q5)

## Acceptance Criteria

- [ ] Fixtures for the connection payload and G1–G8 in `fixtures/teamwork-graph/`, scrubbed (no
      hostname, cloud ID, account ID, group ID; consistent placeholders)
- [ ] `docs/evidence/teamwork-graph.md` states, each with its fixture: accepted principal types, upsert
      behaviour, time to indexed (or "not indexed after 30 min"), whether G1 was found and G4 was not
      found in Rovo search, delete behaviour, and the not-connected error
- [ ] The admin connection click path is written step by step in the evidence file (judges' guide input)
- [ ] If G3 shows groups or roles cannot be principals, the evidence says what ADR-0025 must change,
      and a BL-01 entry is logged for M3-06 (this ticket does not edit ADR-0025)
- [ ] Connection removed and spike app uninstalled at the end

## Deliverables

- `spikes/teamwork-graph/` (spike app)
- `fixtures/teamwork-graph/*.json`, `fixtures/teamwork-graph/README.md`
- `docs/evidence/teamwork-graph.md`
- `docs/recon/teamwork-graph/` (gitignored screenshots, notes)

## Validation Gate

```bash
set -euo pipefail
ls fixtures/teamwork-graph/connection-change*.json >/dev/null
for p in G1 G2 G3 G4 G5 G7 G8; do ls fixtures/teamwork-graph/$p*.json >/dev/null; done
for f in fixtures/teamwork-graph/*.json; do jq empty "$f"; done
grep -qiE 'principal' docs/evidence/teamwork-graph.md
grep -qiE 'indexed|not indexed' docs/evidence/teamwork-graph.md
grep -qi 'Connections' docs/evidence/teamwork-graph.md
if grep -rnE '[a-z0-9-]+\.atlassian\.net|712020:|"atlassianAccountId": *"[0-9a-f]{24}"' fixtures/teamwork-graph | grep -v 'example\.atlassian\.net'; then echo "forbidden match above"; exit 1; fi
if grep -nE 'confluence|^\s*licensing:' spikes/teamwork-graph/manifest.yml; then echo "forbidden match above"; exit 1; fi
git check-ignore -q docs/recon/teamwork-graph/x
./scripts/check-no-secrets.sh
```

## Handoff

- **M3-06** needs: accepted principal types (decides how ADR-0025's mirroring is implemented, or a
  revision), G1/G2/G7/G8 fixtures for the adapter tests, the index delay for the UI's status column.
- **M3-07** needs G7 (delete) for uninstall purge.
- **M4-01** needs the admin connection path and the measured index delay for the judges' guide.
- Comment on this issue: principal types accepted, indexed yes/no and delay, G4 leak check result.
