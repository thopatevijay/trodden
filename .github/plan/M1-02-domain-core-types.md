---
title: "M1-02 · Domain core types: stable IDs, event log, case model, step and evidence invariants"
milestone: "M1 · Walking Skeleton"
labels: ["backend", "critical"]
blocked_by: ["M0-07"]
estimate: "3h"
resources: []
needs: ["P-01"]
---

## Context

Trodden's promise is "every step is backed by n of N real cases". That promise lives in
`src/domain`, the pure TypeScript core with no Forge, SDK or I/O imports
([ADR-0001](../../docs/adr/0001-forge-modular-monolith.md)). Every later domain ticket (mining,
decision rules, replay, render) builds on the types fixed here, so the invariants must be enforced
by the types and by validators, not by convention:

- activities and procedures are keyed by **IDs**, never names; names are resolved when read
  ([ADR-0024](../../docs/adr/0024-stable-ids.md))
- every step and count comes from the event log; the LLM only writes wording
  ([ADR-0008](../../docs/adr/0008-llm-for-wording-only.md)), so a `Step` cannot exist without
  evidence keys
- the team comes from a field, never from the API actor (`docs/architecture.md` §2)

Rubric: Technological Implementation and Innovation (evidence per step is the product's core
differentiator).

## Scope

All files under `src/domain/`; no imports outside `src/domain` and the TypeScript standard library.

1. **Stable IDs** (`src/domain/ids.ts`): branded string types `ProjectId`, `IssueTypeId`,
   `IssueId`, `StatusId`, `FieldId`, `AccountId`, `RunId`, `ProcedureId`; and `ActivityId`, built
   only by `activityFromStatus(statusId)` → `status:<id>` or `activityFromField(fieldId, valueId)`
   → `field:<fieldId>:<valueId>`. A parser `parseActivityId` rejects anything else (for example a
   status name). Constructors validate shape (Jira IDs are digit strings; field IDs are
   `customfield_<digits>` or a system field ID).
2. **Event log** (`src/domain/history/`): `Event { activityId, at (epoch ms), team: string | null, source: 'status' | 'field', seq }`
   and `Case { issueId, projectId, issueTypeId, resolvedAt, attributes: Record<FieldId, string | number | null>, events }`.
   `buildCase(input)` takes plain change records (`{ at, fieldId, toId, changeId }`, the shape the
   Jira adapter will produce) and a `teamFieldId | null`, and returns a `Case` whose events are
   sorted by `at`, then `changeId`, so the order is deterministic.
3. **Draft model** (`src/domain/draft.ts`): `Step { key, activityId, label: { deterministic: string | null; llm: string | null }, team, support: { n, N }, evidenceKeys: IssueId[] }`,
   `Edge { from, to, cases }`, `Draft { runId, procedureId, N, steps, edges, branches: [], exceptions: [] }`.
   Step `key` is derived from the activity ID (`stepKey(activityId)`), never from a label.
4. **Invariants** (`src/domain/invariants.ts`): `validateStep(step, N)` and `validateDraft(draft)`
   return a list of typed violations (never throw on user data):
   - `0 < n ≤ N`; `evidenceKeys.length === n`; evidence keys distinct and valid `IssueId`s
   - step keys unique in a draft; every edge references existing step keys
   - `label.llm` ≤ 80 characters and `label.deterministic` ≤ 120 (caps per [ADR-0012](../../docs/adr/0012-untrusted-text.md))
5. **Run state machine** (`src/domain/run.ts`): `RunState` union
   `queued → collecting → mining → labelling → drafted | failed` and `nextRunState(state, event)`,
   which rejects illegal transitions.
6. Unit tests beside each file; synthetic inputs only (no fixtures needed).

## Out of scope

- Mapping raw Jira JSON to change records (the Jira adapter, M1-03)
- Mining, filtering, spine and decision rules (M1-03 naive graph, M2-01, M2-02)
- Versions, conformance and drift types (M2-08, M3-03)

## Acceptance Criteria

- [ ] `npx vitest run src/domain` passes with tests for every invariant above, including:
      a status **name** passed where an `ActivityId` is expected fails to parse; a step with
      `n > N`, duplicate evidence keys, or `evidenceKeys.length !== n` yields a violation;
      `buildCase` sorts out-of-order and same-timestamp changes deterministically (same input,
      shuffled, gives identical output)
- [ ] `nextRunState` accepts every legal transition and rejects every illegal one (table-driven test)
- [ ] `src/domain` imports nothing outside itself (the landing-checks grep passes)
- [ ] `npm run typecheck` passes with `strict` on; branded IDs prevent passing a `StatusId` where
      an `IssueId` is expected (a `// @ts-expect-error` type test in `src/domain/ids.test-d.ts` or
      equivalent vitest type test)
- [ ] `./scripts/landing-checks.sh --fast` passes

## Deliverables

- `src/domain/ids.ts`, `src/domain/history/case.ts`, `src/domain/history/index.ts`
- `src/domain/draft.ts`, `src/domain/invariants.ts`, `src/domain/run.ts`, `src/domain/index.ts`
- Tests beside each file

## Validation Gate

```bash
set -euo pipefail
npx vitest run src/domain
npm run typecheck
npm run lint
# ADR-0001: the domain imports only itself
! grep -rnE "from ['\"](@forge/|node:|axios|react)" src/domain
! grep -rnE "from ['\"]\.\./\.\./(adapters|handlers)" src/domain
./scripts/landing-checks.sh --fast
```

## Handoff → M1-03, M2-01, M2-02, M2-05, M3-03

Comment: the exported types and functions (`src/domain/index.ts`), the `ActivityId` format, the
change-record shape `buildCase` expects (M1-03's Jira adapter produces it), and the label caps.
