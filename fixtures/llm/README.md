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
