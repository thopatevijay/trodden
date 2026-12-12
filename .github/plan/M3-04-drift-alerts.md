---
title: "M3-04 · Drift alerts: rolling post-approval window, alert UI (re-confirm, revise, exception), home badge"
milestone: "M3 · Watch & Trust"
labels: ["backend", "frontend", "critical"]
blocked_by: ["M3-03"]
estimate: "6h"
resources: []
needs: ["P-01"]
---

## Context

Storyboard 3:10: "Simulate new work → six refunds skip the legal check → drift alert → revise to v2 →
version history". The written procedure stays true because practice is watched; this is the
product's Innovation claim. The rules:
- A drift alert fires when the same deviation reaches **k of the last N** checks (default 3 of 10;
  architecture §2), counting only cases resolved after approval.
- Alerts have UNIQUE (`procedure_id`, `version_n`, `deviation_key`, `window_end`), and every write
  is a guarded insert ([ADR-0004](../../docs/adr/0004-append-only-consistency.md),
  [ADR-0006](../../docs/adr/0006-idempotency-keys.md)).
- The alert lifecycle is `open → reconfirmed | revised | exception`.
- Only the owner or a project admin acts ([ADR-0011](../../docs/adr/0011-authorization.md)).
- "Workflow changed since vN" is a separate banner, never an alert
  ([ADR-0024](../../docs/adr/0024-stable-ids.md)).

## Scope

**Domain (`src/domain/conformance/drift.ts`, pure)**

Given the version's checks in resolved order, the alert decisions so far, and k/N, it returns the
deviation keys that should open an alert:
- It looks only at checks resolved after the later of `approved_at` and that key's latest
  `reconfirmed` time.
- It excludes deviation keys marked `exception` for this version. A check whose only deviations are
  exceptions counts as conforming for the rate.
- `window_end` is the `resolved_at` of the newest check in the window.

**Persistence (`src/adapters/sql/drift.ts` + a migration)**
- Alert insert: `INSERT … SELECT … WHERE NOT EXISTS (open alert for procedure, version, key)`. While
  drift continues, an open alert is never duplicated.
- Resolutions are append-only `drift_alert_resolution` rows with UNIQUE `alert_id`. "Open" means
  "has no resolution row", derived by query.
- Audit rows with `idem_key` for each decision.

**Evaluation** runs in M3-03's `afterCheck` hook, inside the same consumer, so a verdict and its alert
land within the ≤ 2 min SLO. A `DriftAlertRaised` log line carries the `procedureId`.

**Resolvers (`src/handlers/resolvers/drift.ts`)**

| Resolver | Does |
|---|---|
| `drift.list` | open alerts and the conformance rate for the procedure in context |
| `drift.reconfirm` | v_N stays; the window restarts for that key |
| `drift.exception` | marks the deviation key an accepted exception for v_N; with a reason ≤ 280 chars, stored as untrusted text |
| `drift.revise` | starts a new discovery run (M2-03, queued, IDs only) over cases including the post-approval ones, with `base_n = N`; writes the `revised` resolution with the `run_id`; the owner reviews and approves v_{N+1} through M2-07/M2-08's guarded insert |
| `drift.badge` | counts open alerts across the procedures the user can BROWSE, with one bulk permission call |

- IDs come from `req.context`; no access returns "not found".
- Only the owner or a project admin may reconfirm, take an exception or revise.

**UI**, built to the `docs/design/` drift spec (M0-09):
- An alert card on the procedure page. Plain-language deviation: "Legal check skipped in 6 of the last
  10 cases since v1". Evidence issue keys link to the issues. Three actions, each with a confirm
  dialog explaining the consequence.
- A "Workflow changed since vN" banner listing the unknown statuses by name, resolved when read.
- The conformance rate, e.g. "8 of 10 conforming since v1". No durations for sample data (ADR-0021).
- A home badge on the project page's work-type list.
- One line in the M2-12 issue panel: "Drift open on vN".
- Empty, loading and error states. Strings in `static/ui/src/i18n/en.json`. Times in the viewer's time
  zone ([ADR-0018](../../docs/adr/0018-global-readiness.md)).

## Out of scope

- Notifications by email or Slack (no egress; future vision)
- Changing k/N in the UI: the defaults live in the KVS settings; an admin editor goes to the backlog
  if wanted
- Simulated work (M3-05)

## Acceptance Criteria

- [ ] `npx vitest run src/domain/conformance/drift` covers:
  - 2 of 10 → no alert
  - 3 of 10 → an alert
  - continued drift → no duplicate
  - after reconfirm, the window restarts
  - an exception key is ignored, and those checks count as conforming
  - `workflow_changed` checks never alert
- [ ] Six `skipped:<legalCheckKey>` checks out of ten (the M3-05 shape) give exactly one open alert
      (domain + adapter test on recorded check rows)
- [ ] A concurrent duplicate insert (the same call twice) leaves one alert row (adapter test against
      the SQL fixture/harness used in M2-08)
- [ ] `drift.revise` enqueues a run carrying only `{runId}`. Approving it creates v_{N+1}, and later
      checks use v_{N+1}
- [ ] A non-owner non-admin calling reconfirm, exception or revise is refused. A user without BROWSE
      gets "not found" from `drift.list` and isn't counted in `drift.badge` (resolver tests)
- [ ] The UI tests render the alert card, banner, badge and panel line in the empty, loading, error
      and populated states; axe has no serious or critical violations
- [ ] `ui-reviewer` returns PASS on screenshots at 375, 768 and 1440 px, light and dark

## Deliverables

- `src/domain/conformance/drift.ts` + tests
- `src/adapters/sql/drift.ts`, a migration in `src/adapters/sql/migrations.ts`
- `src/handlers/resolvers/drift.ts`
- `static/ui/src/screens/procedure/drift/*.tsx`, the badge in `static/ui/src/screens/home/`, and the
  issue panel line
- `static/ui/src/i18n/en.json` keys

## Validation Gate

```bash
set -euo pipefail
npx vitest run src/domain/conformance src/adapters/sql/drift src/handlers/resolvers/drift static/ui/src/screens/procedure/drift static/ui/src/screens/home
npm run typecheck
npm run lint
npm run build -w static/ui
node scripts/validate-manifest.mjs
# no UPDATE on alerts or resolutions
! grep -rniE 'update\s+`?drift_alert' src/adapters/sql
./scripts/landing-checks.sh --fast
```

## Handoff

- **M3-05** needs the expected alert for "6 of 10 skip the legal check" and the k/N defaults.
- **M3-GATE** and **M4-03** need the click path: alert → Revise → draft → approve v2 → history.
- **M4-01** (judges' guide) needs the expected alert text.

Comment with the alert's resolver contracts.
