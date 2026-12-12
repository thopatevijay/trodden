---
title: "M0-03 · Integration spike: Jira REST (search/jql, changelog bulkfetch, permissions) and the points cost, with recorded fixtures"
milestone: "M0 · Recon & Bootstrap"
labels: ["recon", "backend"]
blocked_by: ["M0-00"]
estimate: "3h"
resources: ["DEV_SITE"]
needs: ["P-01", "P-02", "P-04", "P-08", "P-11", "P-12", "P-13"]
---

## Context

Discovery reads the 30–500 most recent resolved items of one work type and their full status/field
history. Since 2 March 2026 Jira rate-limits apps to **65,000 points per hour across all tenants**,
and points count returned objects, not calls ([ADR-0020](../../docs/adr/0020-scaling-in-points.md)).
ADR-0020 says the scaling claim is published **only with measured numbers**, and this spike measures
them. The same calls produce the recorded fixtures that the history adapter, the mining tests and
the permission adapter replay (M1-03, M1-05, M2-01, M2-03), so tests never hit a live site.

Rubric: Technological Implementation (the scaling story as arithmetic) and the judges' trust in
any number we quote (claims discipline, `CLAUDE.md`).

## Scope

Throwaway spike app in `spikes/jira-rest/` (own `manifest.yml`, `forge register` as
`trodden-spike-jira`; scopes `read:jira-work`, `write:jira-work`, `read:jira-user`; no Confluence,
no `licensing`). It exposes a `webtrigger` that runs a named probe **asApp** and returns the raw
response (status, all headers, body) as JSON, and a `jira:projectPage` resolver that runs the same
probe **asUser**. The worker captures with `curl` into `$TMPDIR`, scrubs, and saves to `fixtures/`.
The web trigger URL is never written to the repo.

**Data**: a scratch project `TRODJR` (created by the spike, or by the owner in the UI if the spike's
create call is refused; M0-02 owns that question) with **60 issues** of one type, each moved through
4–7 status transitions using the project's existing workflow, 10% with a reopen, 20% with 1–3
comments, and an assignee change on half. Seeded with `POST /rest/api/3/issue/bulk` and
`POST /rest/api/3/issue/{id}/transitions` from the web trigger, paced under the per-issue write limit
(20 per 2 s).

**Probes** (verify paths and bodies against the Jira v3 OpenAPI spec on the day):

| Probe | Call | Record |
|---|---|---|
| P1 | `GET /rest/api/3/search/jql` bounded JQL `project = X AND issuetype = Y AND statusCategory = Done ORDER BY resolutiondate DESC`, `fields=status,resolutiondate,issuetype,<team field>`, `maxResults` 50 and 100, paginate with `nextPageToken` | each page, the max honoured page size |
| P2 | `POST /rest/api/3/changelog/bulkfetch` for the 60 issue IDs, `fieldIds` [`status`] then [`status`, `assignee`, one custom field], `maxResults` default and 10000 | each page, ordering, the shape of each item |
| P3 | `GET /rest/api/3/issue/{key}/changelog` (fallback) for 3 issues | page shape |
| P4 | Comments: `GET /rest/api/3/issue/{key}/comment` vs `fields=comment` in search | both shapes |
| P5 | `POST /rest/api/3/permissions/check` (bulk) for BROWSE_PROJECTS on 3 project IDs and ADMINISTER_PROJECTS on 1, as the user | the shape M1-05 parses |
| P6 | `GET /rest/api/3/mypermissions?permissions=BROWSE_PROJECTS&projectId=…` as the user | single-project fallback |
| P7 | A request for an issue the user cannot see (a project with the user removed from BROWSE, or a non-existent key) | the 404 body (for "not found") |
| P8 | Statuses and fields by ID: `GET /rest/api/3/statuses/search`, `GET /rest/api/3/field` | the ID → name resolution (ADR-0024) |
| P9 | Deliberate burst: 120 `GET`s in 1 s to one endpoint | whether a 429 appears, its `Retry-After` and `RateLimit-Reason` headers |

**Points measurement**: for every response, record all rate-limit-related headers (whatever Jira
returns, e.g. names starting `X-RateLimit`, `RateLimit`, `Beta-RateLimit`). If a header reports
points used or remaining, compute the cost per call from it. If none does, compute the cost from the
documented formula (1 point per call + 1 per returned object; user objects 2) and say plainly in the
evidence file that the number is **derived, not observed**. Then write the arithmetic:

- points per discovery of N cases (N = 30, 100, 500) = search pages + bulkfetch pages (+ comments when
  suggestions are on, sampled ≤ 50)
- points per conformance check (one resolved issue: one search hit + one changelog fetch)
- discoveries and checks per hour inside 65,000 points, app-wide, and the active-site count at which
  the per-tenant tier must be requested (the "about 500 sites" in ADR-0020, confirmed or corrected)

Update **ADR-0020** with a dated "Measured (M0-03)" section holding that arithmetic and a link to the
evidence file. Teardown: delete `TRODJR` permanently and uninstall the spike app.

## Out of scope

- The product's Jira adapter, retries and 429 requeue (M1-03, M2-03)
- Seeding the sample workspace or creating workflows (M0-02, M2-04)
- The production-scale points load test (M3-11 proves the numbers with the real pipeline)

## Acceptance Criteria

- [ ] Fixtures for P1–P9 in `fixtures/jira/`, each a JSON file with `request` (method, path, body
      without secrets), `status`, `headers` and `body`; `fixtures/jira/README.md` lists each file,
      what it proves and the date recorded
- [ ] At least one fixture holds the full 60-issue changelog via bulkfetch (the file mining tests replay)
- [ ] Fixtures are scrubbed: no real hostname, cloud ID, account ID or email; account IDs replaced
      consistently (`acc-01`, `acc-02`, …) so assignee changes still line up
- [ ] `docs/evidence/jira-points.md` gives the cost per call type (observed or derived, labelled), the
      per-discovery and per-check arithmetic for N = 30/100/500, and the hourly capacity
- [ ] ADR-0020 has a dated "Measured (M0-03)" section with the same numbers and a link
- [ ] The 429 behaviour (P9) is recorded, or the evidence says no 429 was reached at 120 req/s
- [ ] `TRODJR` deleted and the spike app uninstalled (recorded in `docs/recon/jira-rest/notes.md`, gitignored)

## Deliverables

- `spikes/jira-rest/` (spike app)
- `fixtures/jira/*.json`, `fixtures/jira/README.md`
- `docs/evidence/jira-points.md`
- `docs/adr/0020-scaling-in-points.md` (Measured section)
- `docs/recon/jira-rest/` (gitignored)

## Validation Gate

```bash
set -euo pipefail
for p in P1 P2 P3 P4 P5 P6 P7 P8 P9; do ls fixtures/jira/$p*.json >/dev/null; done
for f in fixtures/jira/*.json; do jq -e 'has("status") and has("headers") and has("body")' "$f" >/dev/null; done
# the bulkfetch fixture covers all 60 seeded issues
jq -s '[.[].body.issueChangeLogs[]?.issueId] | unique | length' fixtures/jira/P2*.json | awk '$1<60{exit 1}'
if grep -rnE '[a-z0-9-]+\.atlassian\.net' fixtures/jira | grep -v 'example\.atlassian\.net'; then echo "forbidden match above"; exit 1; fi
if grep -rnE '712020:|"accountId": *"[0-9a-f]{24}"|[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[a-z]{2,}' fixtures/jira; then echo "forbidden match above"; exit 1; fi
grep -q 'Measured (M0-03)' docs/adr/0020-scaling-in-points.md
grep -qiE 'observed|derived' docs/evidence/jira-points.md
grep -q '65,000' docs/evidence/jira-points.md
git check-ignore -q docs/recon/jira-rest/notes.md
./scripts/check-no-secrets.sh
```

## Handoff

- **M1-03** (walking skeleton) needs the P1/P2 fixtures and shapes for the history adapter.
- **M1-05** needs P5/P6/P7 (bulk BROWSE check and the "not found" path).
- **M2-01** needs the 60-issue changelog fixture for mining tests.
- **M2-03** needs page sizes, the 429 headers and the per-discovery points for the lease and requeue.
- **M3-11** needs the derived numbers it must prove under load.
- Comment on this issue: the points table, the hourly capacity, and whether cost was observed or derived.
