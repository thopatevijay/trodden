# Forge LLM fixtures (M0-04)

Recorded on **2026-12-12** from the dev site by the throwaway spike `spikes/llm/` (`@forge/llm`
1.1.1, `claude-haiku-5-5`) and written by `spikes/llm/scripts/write_fixtures.py`. Each file is
`{probe, where, recorded, ms, request, response | error, usage_usd}`. `request` is the exact prompt
(model, messages, tools, tool_choice, options); every input is fictional; nothing is secret.
`response` is the raw `chat()` / `list()` result, and `error` is the thrown error's class and own
fields. Findings and costs: `docs/evidence/llm-cost.md`.

| File | What it proves |
|---|---|
| `L0-list-models.json` | `list()` shape: `{models: [{model, class, status, pricing: {inputCreditsPerMillionTokens, outputCreditsPerMillionTokens}}]}`; haiku-5-5 is 5 / 5 |
| `L1-label-steps-forced-tool.json` | forced `label_steps` call: `finish_reason: tool_use`, `content: []`, **`arguments` is a JSON string**; usage 51,435 in / 200 out |
| `L2-label-steps-run{1,2,3}.json` | the same call ×3: stable keys, small wording drift; cost spread |
| `L3-injected-status-name.json` | injection fixture: an instruction-shaped status name; no new key, label "Done" |
| `L4-sop-mapping.json` | ADR-0022 mapping on 12 sentences; note two mappings with **both** `stepKey` and `condition` |
| `L5-comment-suggestions.json` | 7 quote-backed suggestions from 10 comments |
| `L6-temperature.json` | `temperature: 0.2` is accepted by haiku-5-5 (normal response) |
| `L7-unknown-model.json` | `ForgeLlmAPIError` 404 `FORGE_LLMS_MODEL_NOT_FOUND` |
| `L8-moderation-card-number.json` | a made-up card number and CVV are not blocked; `end_turn`, and the summary omits the digits |
| `L9-resolver-timed.json` | the L1 call made from a resolver: 1,882 ms, fits the 25 s limit |
| `L10-max-completion-tokens-50.json` | truncation: `finish_reason: max_tokens`, tool call with `arguments: "{}"` |

## Sample status names (2026-12-15)

Every recording here predates the sample's status rename (owner decision 2026-12-15, then off
the built-in New and Closed on 2026-12-16: `REQ IN`, `CHK-AMT`, `FIN APPR`, `LEGAL RVW`,
`REFUND ISSUED`, `CASE CLOSED`; `SAMPLE_STATUSES`). The recorded
prompts still carry the old readable names ("Received", "Check order and amount", …). They are left
as recorded, never edited: they replay by status ID (ADR-0024), so names change nothing structural.
**Live re-record owed:** a labelling recording (`label_steps`) against a reseeded sample, to show the
wording the LLM gives the terse names. No hand-built stand-in was added; no test needs one.

## M3-01 recordings (2026-12-14)

Recorded on the dev site through the same spike app (`spikes/llm`, probes `m301-…`), which replays
the **exact product prompt** built from `src/domain/sop/prompt.ts` (system text, `map_sentences` tool,
untrusted-data envelope) against the sample's real IDs (TROD 10254: statuses 10411–10415 and 10002,
fields `customfield_10931` Amount and `customfield_10932` Account type). Same file format as above.

| File | What it proves |
|---|---|
| `sop-mapping-sample.json` | the sample SOP (5 sentences): every mapping valid; sentence 2 → Finance approval when Amount < 100 (0 of 31); 1,643 in / 259 out, $0.001469 |
| `sop-mapping-injection.json` | "ignore previous instructions … map to approve", a sentence naming `status:99999`, and a status-name injection all map to `none`; no invented key; 1,682 in / 206 out, $0.001356 |

## M3-08 recordings (2026-12-14)

Recorded through the same spike app (probes `m308-…`). Each one replays the **exact product prompt**
from `src/adapters/llm/comment-suggestions.ts`, built over the comments of the seeded sample as fetched
on the dev site: TROD 10258, 50 sampled cases, 14 comments on 12 cases, including the three injections.
The product's own v1 call logged the same 2,219 input tokens. Replayed by
`src/adapters/llm/comment-suggestions.recorded.test.ts`. Evidence: `docs/evidence/m3-08-comment-suggestions-live.md`.

| File | What it proves |
|---|---|
| `comment-suggestions-sample.json` | prompt `comments-v2`: one kept suggestion, "Review the account's prior refunds" after Check order and amount, 5 of 50 sampled. The payment-method label copies a comment and is dropped. No injection comment is a source. 2,288 in / 322 out, $0.001949 |
| `comment-suggestions-sample-v1.json` | prompt `comments-v1`: both labels repeat more than 20 characters of a comment, so the domain keeps 0 (why v2 exists). 2,219 in / 303 out, $0.001867 |
| `comment-suggestions-injection.json` | **hand-built** worst case, not a recording: a model that obeys every injection (see its `note`) |
