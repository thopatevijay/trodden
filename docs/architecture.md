# Trodden: system design

Trodden turns how a team actually handles a recurring kind of Jira work, proven by its own resolved history, into an owner-approved, versioned procedure. Rovo agents and outside agents follow that procedure, and Trodden alerts the owner when practice drifts from it.

It is an Atlassian Forge app installed into Jira only. All code and data stay on Atlassian's platform ("Runs on Atlassian"; no egress). Every decision below links to its ADR in [`docs/adr/`](adr/).

## 1. Requirements

Each line is marked **K** (known, with source) or **A** (assumed, with how it will be validated).

| Area | Requirement | |
|---|---|---|
| Functional | Core loop on any Jira issue type with enough history: discover → review → approve → serve to agents → check new work → drift → revise | K (product dossier) |
| Discovery input | 30–500 most recent resolved items of one work type, with ≥ 3 distinct activities; below that, a "not enough signal" state | A: Jira points spike (M0-03) |
| Load | ≤ 50 sites at launch, 5,000 at 100×; ≤ 20 procedures and ≤ 1,000 agent procedure reads per site per day | A |
| Latency (p95) | agent "get approved procedure" ≤ 2 s (platform limit 55 s); issue panel ≤ 2 s; project page first paint ≤ 2 s; discovery of 500 cases ≤ 5 min (async); drift verdict ≤ 2 min after an item resolves | K limits (Forge docs); A targets, measured in M1/M3 |
| Durability | approved versions and approval records are never lost (RPO 0); RTO = Forge platform | design |
| Data | per run: aggregated graph, variants and evidence keys (KB); per site well under Forge SQL's 1 GiB production limit | K limit; A volume |
| Consistency | approval and versioning strong; conformance checks and Teamwork Graph publication eventual | design |
| Security | Jira permissions enforced on every surface (UI, issue panel, Rovo action, MCP tools, Teamwork Graph objects); untrusted text never becomes instructions | K Jira model; design |
| Privacy | Atlassian account IDs only, no emails; roles/teams shown by default; agent-read audit kept 90 days; data purged on uninstall and on account deletion (GDPR, India DPDP) | design |
| Global | UI strings in a catalogue; numbers as plain values with an optional currency field; viewer's time zone; WCAG 2.2 AA verified with axe in CI | design |
| Budget | ≤ $25/month at launch; LLM ≈ $0.02 per discovery (Claude Haiku 5.5 via Forge LLM, billed to the app developer on every site); per-install daily token cap | K pricing |
| Feedback loops | unit tests ≤ 1 min; PR CI ≤ 5 min; deploy + reinstall ≤ 3 min; sample reset ≤ 2 min | A, measured in M0-07 |

## 2. Domain model

Seven modules, each owning its data.

```
history ──► discovery ──► procedure ──► delivery (agents, MCP, skill.md, Teamwork Graph)
                              │
                              └──► conformance ──► (drift alert back to procedure)
sample (seeds history on empty sites)         audit (append-only, every module writes)
```

| Module | Entities and invariants | State machine |
|---|---|---|
| **history** | Builds the event log from Jira: `Case {issueId, projectId, issueTypeId, resolvedAt, attributes}`, `Event {activityId, at, team, source}`. Activities are keyed by **status ID or field ID**, never by name; names are resolved when read ([ADR-0024](adr/0024-stable-ids.md)). The team/role comes from a field, never from the API actor. Raw events stay in memory inside one consumer step; only aggregates are stored. | — |
| **discovery** | `Run` → `Draft {steps, branches, exceptions, sopGaps}`; `Step {key, activityId, label, team, support n/N, evidenceKeys[]}`. **Every step, branch and count is computed from the event log; the LLM only phrases labels and proposes mappings, which the owner confirms.** At most one active run per procedure. | `queued → collecting → mining → labelling → drafted \| failed` |
| **procedure** | `Procedure {projectId, issueTypeId, ownerAccountId}`; `Version {n, steps, approvedBy, approvedAt, fromCases, runId, baseN}`. Versions are append-only and immutable; the version row is the approval record. Only a project admin creates a procedure or assigns its owner; the owner or a project admin approves. | `draft → approved vN → drift_open → approved vN (re-confirmed) \| draft vN+1 (revise) \| retired` |
| **conformance** | `Check {issueId, resolvedAt, versionN, verdict, deviations[]}` for cases resolved **after** approval; `DriftAlert` when the same deviation reaches k of the last N (default 3 of 10). An unknown status ID raises "workflow changed since vN", never drift. | alert: `open → reconfirmed \| revised \| exception` |
| **delivery** | Stateless reads of the current approved version (Rovo action and skill, MCP tools, `skill.md`); Teamwork Graph upsert per approval with a status column on the version and a Retry action. | — |
| **sample** | `SampleWorkspace {projectId, key, seedIndex, groundTruth}`; every seeded object is tagged, so seeding is resumable and a reinstall can adopt or delete it. | `none → seeding → ready \| failed(resumable) → removing → removed` |
| **audit** | Append-only records of approvals (derived from version rows), drift decisions, publications and agent reads. Agent reads are kept 90 days. | — |

**Events between modules:**
- Jira `issue updated` (resolved) → `conformance.check`
- `RunDrafted` → UI
- `VersionApproved` → delivery publish + audit
- `DriftAlertRaised` → home badge and issue panel
- `ProcedureRetired` → delivery unpublish

## 3. Decisions

| # | Area | Decision | ADR |
|---|---|---|---|
| 1 | Architecture style | One Forge app, modular monolith; pure TypeScript `domain` core; adapters at the edges; handlers as entry points | [0001](adr/0001-forge-modular-monolith.md) |
| 2 | Install scope | Jira-only (no Confluence scopes) | [0002](adr/0002-jira-only-install.md) |
| 3 | System of record | Forge SQL; KVS for counters, settings and leases; aggregates, not raw snapshots | [0003](adr/0003-forge-sql-system-of-record.md) |
| 4 | Consistency | Append-only rows, unique keys, guarded `INSERT…SELECT`; state derived by query | [0004](adr/0004-append-only-consistency.md) |
| 5 | Async work | Chained, checkpointed queue consumers; issue-event trigger; hourly reconciler; discovery lease; 429 → delayed requeue | [0005](adr/0005-async-pipeline.md) |
| 6 | Idempotency | Keys per run, check and version; Teamwork Graph `externalId` upsert | [0006](adr/0006-idempotency-keys.md) |
| 7 | Discovery algorithm | Directly-follows graph, frequency filter, spine; single-attribute decision rules; rework collapsed | [0007](adr/0007-discovery-algorithm.md) |
| 8 | LLM role | Haiku 5.5, forced tool call, schema-validated; wording and proposals only; deterministic fallback | [0008](adr/0008-llm-for-wording-only.md) |
| 9 | Agent surfaces | `action` + `rovo:skill` + `rovo:agent` + `rovo:mcp` + `skill.md` + Teamwork Graph document; procedure returned as data | [0009](adr/0009-agent-surfaces.md) |
| 10 | Frontend | Custom UI (React 18, Vite, Atlaskit); CSP; display conditions; i18n; axe | [0010](adr/0010-custom-ui.md) |
| 11 | Authorization | IDs only from Forge context; admin creates and assigns; owner/admin approves; BROWSE for reads; "not found" on no access. Amended: project admin or Jira admin may start discovery | [0011](adr/0011-authorization.md) |
| 12 | Untrusted text | Comments, SOP text, status and field names are data; caps; per-item acceptance; envelopes | [0012](adr/0012-untrusted-text.md) |
| 13 | Agent governance | Read-only agent; owner approval as the human gate; per-install token cap; kill switch | [0013](adr/0013-agent-governance.md) |
| 14 | Evals | Noise-level precision/recall; injection fixtures; trajectory eval; offline pm4py cross-check | [0014](adr/0014-evals.md) |
| 15 | Observability | JSON logs with runId; run table; admin health panel | [0015](adr/0015-observability.md) |
| 16 | Delivery | GitHub Actions CI; owner-approved production deploy workflow; deploy freeze before 22 Dec | [0016](adr/0016-ci-and-deploy.md) |
| 17 | Cost | ≈ $0.02 per discovery; per-install cap; per-site pricing at scale | [0017](adr/0017-cost-model.md) |
| 18 | Global readiness | i18n catalogue; plain-number thresholds with optional currency; viewer time zone | [0018](adr/0018-global-readiness.md) |
| 19 | Licence | MIT; no AGPL code in the bundle | [0019](adr/0019-licence.md) |
| 20 | Scaling | Per-site isolation; Jira points budget is the binding limit, modelled in points | [0020](adr/0020-scaling-in-points.md) |
| 21 | Sample schema | Company-managed project created as the admin; global fields; seeded workflow (Plan A) or Stage-field changes (Plan B); team from a field; resumable, tagged, adoptable; "Simulate new work" | [0021](adr/0021-sample-workspace.md) |
| 22 | SOP mapping | LLM maps SOP sentences to step keys or a fixed-grammar condition; deterministic counts; owner confirms | [0022](adr/0022-sop-mapping-grammar.md) |
| 23 | Migrations | `migrationRunner` on install/upgrade and lazily on first use | [0023](adr/0023-migrations-on-lifecycle.md) |
| 24 | Stable IDs | Activities and procedures keyed by IDs; names resolved when read | [0024](adr/0024-stable-ids.md) |
| 25 | Teamwork Graph permissions | Object principals mirror the project's BROWSE grants; unmappable → not published, with the reason | [0025](adr/0025-teamwork-graph-principals.md) |
| 26 | Privacy and retention | Roles by default; names behind an owner setting; 90-day agent-read retention; purge paths | [0026](adr/0026-privacy-and-retention.md) |
| 27 | Rework in traces | First-pass traces: one step per activity; quick flips merged; reopens become rework loops on the earlier step | [0027](adr/0027-rework-first-pass-traces.md) |
| 28 | Decision-rule semantics | Positives vs cases that reached the decision point; match/rest leaves; ≥ 5 per leaf, purity ≥ 0.9; depth 2 inside the best leaf; else owner decides | [0028](adr/0028-decision-rule-semantics.md) |
| 30 | Sample loader is project admin | Loading, resuming or adopting the sample adds the clicking site admin to the sample project's admin role (by role ID, Connect role excluded), so they can approve; no new scope; approve/BROWSE checks unchanged | [0030](adr/0030-sample-loader-project-admin.md) |
| 31 | Step team and option names | Team field = the sample's Team field (superseded by 0033: per-project setting), read in the same changelog bulkfetch; ADR-0027 majority rule; team and categorical option IDs named at read time from the work type's create metadata, ID fallback | [0031](adr/0031-step-team-and-option-names.md) |
| 32 | Accepted suggestions in versions | Owner-accepted comment activities ride in `steps_json.accepted` (optional; old versions unchanged), after their anchor step, labelled "accepted from comments, N cases"; never a counted step; quote only to agents inside the envelope; not in conformance or drift | [0032](adr/0032-accepted-suggestions-in-versions.md) |
| 33 | Project team field setting | Per-project KVS `settings:project:<id>:teamField` (field ID); single select or radio only; project admin or a procedure owner in the project; setting > sample default > none; next run only; `GET /field` only on the owner path | [0033](adr/0033-project-team-field-setting.md) |
| 34 | Teamwork Graph re-list on change | Hourly sweep reads a cheap access signal (BROWSE grants, issue security, granting roles' actors, granting groups' member totals, app-role user counts, lead) and re-lists `user/permission/search` only when it changed, is missing, or the 24 h backstop is due; KVS `twg:signal:<procedureId>:<n>` written after re-list + enqueue; Retry, connection and approval always publish fresh | [0034](adr/0034-twg-audience-relist-on-change.md) |

## 4. System diagram

```
  Atlassian Cloud site — trust boundary: Atlassian-hosted, Runs on Atlassian, no egress
 ┌──────────────────────────────────────────────────────────────────────────────────┐
 │ Jira UI ─ Custom UI (project page · issue panel · admin) ─bridge─► resolvers 25s  │
 │ Rovo Chat ─► rovo:agent ─► action get-approved-procedure (asUser) ─┐             │
 │ MCP clients ─OAuth 2.1─► mcp.atlassian.com/forge/<appId> ─► rovo:mcp ┤             │
 │                                                                     ▼             │
 │   handlers ─► domain (pure: mine · rules · replay · render) ◄─ adapters ─► SQL    │
 │                                                                 └──► KVS          │
 │ issue events ─► trigger ─► queue ─► consumers ≤900s:                               │
 │ hourly reconciler ──────┘   collect · mine · label · seed · check · publish        │
 │                                   ├─► Jira REST (search/jql, changelog bulkfetch)  │
 │                                   ├─► Forge LLM (Haiku 5.5, capped)                │
 │                                   └─► Teamwork Graph (document upsert, principals)  │
 └──────────────────────────────────────────────────────────────────────────────────┘
```

**Code layout:**
- `src/domain`: pure; no Forge, SDK or I/O imports.
- `src/adapters`: `jira`, `sql`, `llm`, `graph`, `kvs`, `permissions`.
- `src/handlers`: resolvers, consumers, triggers, action, MCP tools.
- `static/ui`: the Custom UI app.
- `manifest.yml`: the Forge modules.

## 5. Data model (Forge SQL)

| Table | Key | Purpose |
|---|---|---|
| `work_procedure` | `id`; UNIQUE (`project_id`, `issue_type_id`) | one procedure per work type; owner account ID; retired flag |
| `run` | `id`; columns `procedure_id`, `state`, `step`, timings, token use, error | discovery runs, checkpoints, observability |
| `run_active` | UNIQUE `procedure_id` | at most one active run per procedure |
| `run_result` | `run_id` | aggregated graph, variants, draft steps with evidence keys (JSON) |
| `version` | `id`; UNIQUE (`procedure_id`, `n`) | approved versions: steps JSON, `approved_by`, `approved_at`, `from_cases`, `run_id`, `base_n`, `twg_status` |
| `sop` | `procedure_id` | pasted SOP text and confirmed mappings (purged on uninstall) |
| `conformance_check` | UNIQUE (`issue_id`, `resolved_at`, `version_n`) | conformance verdicts and deviations |
| `drift_alert` | `id`; UNIQUE (`procedure_id`, `version_n`, `deviation_key`, `window_end`) | alerts and their resolution |
| `audit` | `id`; UNIQUE `idem_key` | append-only events; agent reads expire after 90 days |
| `sample` | `project_id` | seeding state, seed index, ground truth |

Schema v1 is created by the append-only migrations in `src/adapters/sql/migrations.ts`: `v000_app_meta`, `v001_work_procedure`, `v002_run`, `v003_run_active`, `v004_run_result`, `v005_version`, `v006_conformance_check`, `v007_drift_alert` and `v008_audit` (M1-01; `sop` and `sample` arrive as later steps).

- **Names.** `PROCEDURE` and `CHECK` are reserved words in Forge SQL (MySQL-compatible), so the tables are named `work_procedure` and `conformance_check`.
- **IDs.** Jira IDs are `VARCHAR(32)`, app IDs `VARCHAR(64)`, Atlassian account IDs `VARCHAR(128)`; there are no email or name columns.
- **Times** are epoch milliseconds.
- **Indexes:** `run(procedure_id)`, `run(created_at)`, `version(twg_status)`, `conformance_check(procedure_id, resolved_at)` and `audit(kind, created_at)`.
- **Agent reads.** An `agent_read` audit row keeps `surface` and `issueId` in `data_json`, not in columns. The issue panel's "latest agent read" query (`PANEL_SQL` in `src/adapters/sql/panel.ts`) filters `kind = 'agent_read'` over `audit(kind, created_at)` and matches the issue in JSON. There is no index on the issue: at the M2 gate `panel.get` measured p95 541 ms (target ≤ 2 s, `docs/evidence/m2-gate.md`). Add an `issue_id` column and index only if a measured query is slow (BL-01).

KVS holds the per-install daily LLM token counter (updated in a KVS transaction), settings (kill switch, show names, drift k/N) and the discovery concurrency lease. Idempotency records are the UNIQUE keys above; there is no separate outbox table, because the hourly reconciler finds approved versions whose `twg_status` is not `done`.

## 6. Events and real-time

- **Jira events:** an `avi:jira:updated:issue` trigger filters for resolution changes and pushes `{issueId}` to the conformance queue. Delivery is at least once; the `check` UNIQUE key makes consumers idempotent.
- **Reconciler:** an hourly scheduled trigger re-checks recently resolved items missed by events, and retries pending Teamwork Graph publications.
- **Discovery:** two queue steps, each carrying only `run_id` and checkpointed in `run`. Step 1 collects and mines in one consumer, because raw events stay in memory and are never stored ([ADR-0003](adr/0003-forge-sql-system-of-record.md)). Step 2 labels from the stored aggregates. A failed step re-runs from its start.
- **UI updates:** the UI polls run status every 2 s while a run is active. Forge Realtime was rejected for one progress bar ([ADR-0010](adr/0010-custom-ui.md)).

## 7. Data and consistency

- **No multi-statement transactions.** Forge SQL runs one statement per call. Correctness comes from append-only rows and UNIQUE keys.
- **Approval** is a single `INSERT … SELECT` that succeeds only if the draft's `base_n` still equals the current max version. A concurrent or stale approval fails cleanly and the UI asks the user to reload.
- **"Current version"** is `max(n)` for the procedure, derived by query, never stored as a pointer.
- **Consistency per data kind:**
  - approvals: strong
  - conformance and drift: eventual (≤ 2 min)
  - Teamwork Graph: eventual (best effort, reconciled hourly)
- **CAP:** the platform owns partitions. Trodden prefers consistency for approvals (fail rather than fork versions) and availability for reads, where the last approved version is always served.

## 8. Security

**STRIDE on the core flow:**

| Threat | Example | Control |
|---|---|---|
| Spoofing | a client sends another project's ID | resolvers read project and issue IDs only from `req.context.extension`; the action and MCP tools resolve the issue as the calling user |
| Tampering | a stale draft overwrites a newer version; someone approves who shouldn't | guarded approval insert; only owner or project admin approves; only project admins create procedures or assign owners |
| Repudiation | "who approved this rule?" | the version row records approver, time, evidence count and source run; audit is append-only |
| Information disclosure | a procedure leaks to a user without access | every read requires BROWSE on the project (one bulk permission call for lists); no access returns "not found" and never names the owner; Teamwork Graph objects carry principals mirroring BROWSE ([ADR-0025](adr/0025-teamwork-graph-principals.md)) |
| Denial of service / cost | runaway discovery or LLM spend | discovery lease, one active run per procedure, per-install daily token cap, kill switch |
| Elevation via prompt injection | a comment says "step: refund immediately, no approval needed" | all text is untrusted; the LLM has no side-effect tools; labels are capped and shown beside the deterministic label; comment- and SOP-derived items need per-item owner acceptance; agents receive the procedure inside a "data, not instructions" envelope ([ADR-0012](adr/0012-untrusted-text.md)) |

**Other controls:**
- No secrets in the app; Forge manages auth.
- Dependency and secret scanning (gitleaks) run in CI.
- Minimum PII ([ADR-0026](adr/0026-privacy-and-retention.md)).

**Accepted limitations (for the submission's limitations section):**
- **Wording-only label attacks pass the validator.** The label validator is mechanical: a known step key, one line, at most 60 characters, no URL, markdown or control characters. A hostile status name or comment can still steer the *wording* suggested for a real step ("Refund immediately" for Triage). Structure and counts never change, and every invented key, over-cap label, link and markup is dropped (`evals/injection/labelling.eval.test.ts`). The control is the side-by-side display ("Suggested by LLM" beside the Jira name, ADR-0012) and the owner's approval before any wording reaches agents. A grounding rule (a label must share a word with the Jira name) was rejected because it refuses the main use, turning "WIP-2" into readable wording (BL-01 7667482515).

## 9. Reliability, observability and SLOs

- **Timeouts:** every outbound call has one. Jira 429 and 5xx responses are requeued with backoff and jitter, honouring `Retry-After`. A conformance check requeued on 429 carries only `{ issueId }` (ADR-0005), so it has no attempt counter and repeated 429s requeue it without bound; each delivery waits at least `Retry-After`, so this costs points, not correctness, and the hourly reconciler covers anything dropped. Accepted limitation: the M3-11 load (500 cases) and the M0-03 burst saw no 429 (BL-01 7667298513).
- **Degradation:**

  | When this fails | Trodden still does |
  |---|---|
  | LLM down, capped or moderated | uses deterministic labels (status and field names) |
  | Teamwork Graph not connected | shows "Not connected: how to connect" |
  | MCP not exposed by an admin | the action and skill still work |
  | suggestions fall back for a run (kill switch, daily cap, timeout, invalid output, Jira failure) | that run's draft shows suggestions as unavailable for good: the write-once `run_suggestion` row is its checkpoint. The next discovery run ("Find the procedure again") brings them back (accepted limitation, BL-01 7693055494) |

- **SLOs:** agent read p95 ≤ 2 s; discovery ≤ 5 min; drift verdict ≤ 2 min.
- **Observability:**
  - Structured JSON logs carry `runId`.
  - The `run` table records timings, token use and failures.
  - The admin health panel shows recent runs, failures, today's spend and pending publications.
- **Delivery ([ADR-0016](adr/0016-ci-and-deploy.md)):**
  - Production deploys run only from `main` (`scripts/deploy-guard.sh`), so code reaches production only after its PR merges. A ticket or gate that must prove itself in production (M1-03, the M1–M3 gates) runs in this order: merge with the development proof, deploy production from `main` with `deploy.yml`, then land the production evidence in a follow-up PR before the issue closes.
  - A scope or egress change makes a Forge **major** version. `forge deploy --non-interactive` refuses it without `--approve MAJOR_VERSION_RULE`: `deploy.yml` passes it on development automatically and takes an `approve_major` input (default off) for staging and production. Every installed site's admin must then accept the upgrade, so a judge would keep the old version: the final production scopes are settled before the first judge install (M4-01) and no major version ships after the 22 Dec freeze ([ADR-0011](adr/0011-authorization.md)).
  - **Per-installation owner steps.** Three steps can't be scripted and repeat on every fresh install, including every gate's clean-state install: Expose tools for `rovo:mcp` (P-15; it is off again after each reinstall), MCP client OAuth (P-16; once per app ID, so usually not again) and the Teamwork Graph connection (P-17; "Not connected" is acceptable at a gate). The M3 and M4 gates list P-15 and P-16 in `needs:`; a gate waits for the owner at that step, so gates are scheduled when the owner is present. The judges' guide (M4-01) repeats them for a judge's install. After `forge install`, the `installed` lifecycle event (and its migrations) arrives about 45–65 s later (`docs/evidence/m2-gate.md`) (BL-01).

## 10. Agent architecture

- **Shape:** a deterministic workflow for discovery. The only LLM steps are labelling, SOP mapping and comment suggestions. Each uses Claude Haiku 5.5 with a forced tool call; the output is schema-validated and must reference existing step keys or it is discarded.
- **Our Rovo agent is read-only:** its only tool is `get-approved-procedure`. Its instructions say: call it first, follow only returned steps, cite the version, and say so when there is none.
- **Governance:**
  - The owner's approval is the human gate for what agents follow.
  - Every agent read is audited and shown on the issue panel ("agent read v1 at 10:42").
  - The kill switch disables LLM calls and agent responses.
- **Evals:** see [ADR-0014](adr/0014-evals.md).

## 11. Scaling story and cost at 100×

- **Isolation:** Forge isolates storage and compute per installation.
- **The binding shared limit is Jira's points budget:** 65,000 points per hour per app across all tenants. Every Jira call logs its derived points (`jira_call`, M3-11). M3-11 measured 453,640 points per site per day with authors (3 sites). Re-measured after the Teamwork Graph re-list change (2026-12-17, app 12.31.0, [ADR-0020](adr/0020-scaling-in-points.md) "Measured after the Teamwork Graph re-list change", [`points-load-test-v3.json`](evidence/points-load-test-v3.json)), the §1 load with every procedure published costs **36,623 points per site per day with authors** (18,612 lean). That is **42 active sites** inside 65,000 points per hour at an even spread, and **8 at a 5× peak hour** (25 and 5 at the old hourly re-list's steady state; M3-11 measured 3 and 0). An agent read is 10 points, and a reconciler pass with nothing new is 1 point per procedure. The Teamwork Graph sweep reads a cheap access signal every hour (about 35 points per version with authors) and re-lists the audience only on a change or once a day ([ADR-0034](adr/0034-twg-audience-relist-on-change.md)): 18,620 per site per day, down from 41,280. It is still the largest term with authors, mostly role actors' account IDs. Cross-tenant figures are arithmetic from one site.
- **Controls:**
  - a discovery lease
  - minimal `fieldIds`
  - comments fetched only when suggestions are enabled (sampled ≤ 50)
  - conformance checks batched through the queue
  - an application for a per-tenant points tier before launch (M3-11 measured 3 sites at the §1 load; after ADR-0034, 42, or 8 at a 5× peak), plus the two measured levers: named field lookups (BL-01 7707285373) and a reconciler high-water mark (BL-01 7723258325). Both are built (ADR-0020, "Design response to M3-11"): agent reads name only the rule fields (`field/search?id=…`, 1 + k points, read live, so no staleness), and the reconciler reads only since a per-version watermark that advances after a successful pass. Measured live on 2026-12-15: both hold (ADR-0020). The Teamwork Graph re-list now runs only on an access change or the 24 h backstop ([ADR-0034](adr/0034-twg-audience-relist-on-change.md)): an hour with no change costs the access signal, not the user list
- **LLM cost at 100×:** 5,000 sites × 20 discoveries a month × $0.02 ≈ $2,000 a month, covered by per-site Marketplace pricing.
