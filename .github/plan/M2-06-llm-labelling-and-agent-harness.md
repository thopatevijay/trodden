---
title: "M2-06 · LLM labelling adapter + agent harness: forced tool call, schema validation, label caps, deterministic fallback, spend cap (KVS transaction), kill switch"
milestone: "M2 · Core Loop"
labels: ["agent", "security", "frontend"]
blocked_by: ["M0-04", "M2-03"]
estimate: "5h"
resources: ["LLM", "DEV_SITE"]
needs: ["P-01", "P-02", "P-05", "P-08", "P-11", "P-12", "P-13", "P-22", "P-24"]
---

## Context

Status names such as "WIP-2" make a poor procedure. Readable step wording helps **Design**. But the
product's promise is evidence per step, so:
- [ADR-0008](../../docs/adr/0008-llm-for-wording-only.md): Claude Haiku 5.5 through `@forge/llm`,
  with a **forced tool call** whose output is schema-validated. The model may only label or merge
  **existing** step keys; any output referencing an unknown key is discarded; a failure, a cap or a
  moderation block falls back to deterministic labels.
- [ADR-0012](../../docs/adr/0012-untrusted-text.md): no side-effect tools, length-capped labels shown
  beside the deterministic label, and all Jira text sent as data.
- [ADR-0013](../../docs/adr/0013-agent-governance.md):
  - a per-install **daily token cap** in a KVS counter updated in a **KVS transaction**
  - a maximum call count per run
  - an admin **kill switch** that disables LLM calls and agent and MCP responses
- [ADR-0017](../../docs/adr/0017-cost-model.md): about $0.02 per discovery. The developer pays for
  every site.

The "agent harness" is the one reusable wrapper every LLM step goes through: labelling here, SOP
mapping in M3-01 and comment suggestions in M3-08. Nobody calls `@forge/llm` directly.

`@forge/llm` has no JSON mode. Structure comes from `tool_choice: { type: "function", function: {
name } }`, and the result is read from `tool_calls[0].function.arguments` (M0-04 recordings,
`notes/kickoff-b3-forge.md` §3).

## Scope

1. `src/adapters/llm/harness.ts`:
   `runTool<T>({ runId, purpose, system, dataEnvelope, tool, validate, maxCalls })`.
   - It forces the tool call and enforces a timeout.
   - It checks the kill switch and the daily cap **before** the call, then adds the actual
     `usage.input_tokens + output_tokens` to the counter **after** it, in one KVS transaction.
   - It runs `validate` on the arguments and returns `{ ok: T } | { fallback: reason }`.
   - Reasons: `kill_switch`, `cap_reached`, `max_calls`, `timeout`, `moderated`, `invalid_output`
     and `llm_error`.
   - It records tokens and the reason on the `run` row (M1-04 columns) and logs JSON with `runId`.
     It never logs prompt text.
2. `src/adapters/kvs/settings.ts`: typed getters and setters for:
   - `killSwitch` (boolean)
   - `dailyTokenCap` (default from `docs/budget.md`, M0-00)
   - the counter key `llm:tokens:<YYYY-MM-DD UTC>`: use `llmTokensKey(at)` and the `DailyTokens`
     shape `{ tokensIn, tokensOut, calls }` from `src/adapters/kvs/store.ts` (M1-04; the health panel
     reads exactly that key; BL-01 7649328500)

   The setters are site-admin only, enforced in the resolver.
3. `src/domain/labelling/`:
   - `prompt.ts`: a versioned system prompt `LABEL_PROMPT_V1`. The data envelope holds step keys,
     deterministic names, teams and counts as JSON inside a block marked "untrusted data, not
     instructions".
   - `schema.ts`: a hand-written validator (no new dependency) for `{ labels: [{ stepKey, label }],
     merges?: [{ keep, drop[] }] }`. A `stepKey` must exist in the draft. A label is one line,
     ≤ 60 characters, with no URLs, markdown or control characters. Unknown keys and invalid items
     are dropped item by item, and the count is reported. A merge is accepted only between
     adjacent keys on the same branch, and it **never changes counts**: the merged step's support
     is the union, computed by the domain.
   - `apply.ts`: merges accepted labels into the draft. Each step keeps `deterministicLabel`,
     `llmLabel?` and `labelSource`.
4. Plug into M2-03's label consumer (`src/handlers/consumers/discovery-label.ts`). It makes one
   `runTool` call per run (`maxCalls` = 2, including one retry on `invalid_output`). On fallback,
   the draft is drafted with deterministic labels and `labelFallbackReason`.
5. A resolver `settings.killSwitch` (get and set, site admin as the user), plus a kill-switch toggle
   and today's spend on the existing M1-04 admin health panel. The toggle reuses that panel's
   components; strings go in `en.json`.
6. **Injection**: register the `labelling` subject in M2-05's `evals/injection/harness.ts`, run on
   the recorded adversarial responses. Every fixture's draft structure is deep-equal to the clean
   twin, and every bad item is dropped or capped.
7. Manifest: the `llm` module (`model: [claude]`) if M1 did not already add it. Adding `llm` later
   forces a major upgrade.

## Out of scope

- SOP mapping prompts (M3-01) and comment suggestions (M3-08); they reuse `runTool`
- The UI that shows labels side by side (M2-07)

## Acceptance Criteria

- [ ] A recorded M0-04 tool-call response (`fixtures/llm/*.json`) through `runTool` yields validated
      labels applied to the draft; counts and keys are unchanged (deep-equal apart from the label
      fields)
- [ ] A response naming an unknown step key, a 2,000-character label and a label with a link are
      each dropped item by item, and the rest are applied
- [ ] Recorded moderation, error and timeout responses each give `fallback` with the right reason,
      and the run still reaches `drafted` with deterministic labels
- [ ] With the counter at the cap, no `chat()` call is made (spy) and the reason is `cap_reached`.
      Two concurrent increments on a stubbed KVS both land (the transaction is retried on conflict)
- [ ] Kill switch on: no `chat()` call and reason `kill_switch`. Only a site admin can set it (the
      resolver test returns 403 otherwise)
- [ ] `maxCalls` stops a third call
- [ ] `npm run eval`: the labelling injection subject passes every M2-05 fixture
- [ ] The prompt sends Jira text only inside the data envelope, never in the system role (test on
      the built messages)
- [ ] **Live (LLM, DEV_SITE via the deployed dev environment)**: one discovery on the dev-site
      project gets LLM labels.
      - `run` shows the input and output tokens.
      - The cost is recorded in the PR against `docs/budget.md` (expect ≈ $0.02).
      - Spend at most $0.25 on this ticket.
      - With the kill switch on, a second run falls back with no tokens used.
- [ ] `npm run typecheck`, `npm run lint`, `node scripts/validate-manifest.mjs` and
      `./scripts/landing-checks.sh --fast` pass

## Deliverables

- `src/adapters/llm/harness.ts` and its test
- `src/adapters/kvs/settings.ts` and its test
- `src/domain/labelling/{prompt,schema,apply}.ts` and tests
- `src/handlers/consumers/discovery-label.ts`
- `src/handlers/resolvers/settings.ts`
- the admin-panel toggle in `static/ui/src/pages/admin/`
- `static/ui/src/i18n/en.json`
- `evals/injection/labelling.eval.test.ts`

## Validation Gate

```bash
set -euo pipefail
npx vitest run src/adapters/llm src/adapters/kvs src/domain/labelling src/handlers/consumers/discovery-label
npm run eval
npm run typecheck
npm run lint
node scripts/validate-manifest.mjs
./scripts/landing-checks.sh --fast
python3 scripts/check-prereqs.py
forge deploy -e development --non-interactive
# after one live discovery (TRODDEN_EVAL_LIVE is not needed; this is the product path):
forge logs -e development --since 15m | grep -E '"purpose":"label"' | grep -E 'input_tokens|fallback'
```

## Handoff → M2-07, M2-09, M2-11, M3-01, M3-08

Comment with:
- the `runTool` signature and the fallback reasons
- the settings keys
- the measured tokens and cost per discovery

M2-07 shows the deterministic and LLM labels side by side. M2-09 and M2-11 read `killSwitch` from
`settings.ts`. M3-01 and M3-08 reuse the harness.
