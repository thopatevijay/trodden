# M3-02 live: "Use the sample SOP" through the real UI (carried from M3-01 AC 9)

Run on the dev site `one-atlas-twia.atlassian.net`, 2026-12-14, as the site admin (procedure owner).
Build: branch `feat/m3-02-sop-gaps-ui-14-12-2026` at `3d55882` (main `e2b1752` merged), deployed with
`forge deploy -e development` as app version **11.52.0** (deployment 2026-12-14T13:35:07Z; confirmed as the
live development deployment with `forge deploy list -e development` before the run). Sample workspace
untouched: TROD, "Refund over policy limit", v1 approved.

## Click path (storyboard 1:00)
1. Trodden tab on TROD → "Review draft" on *Refund over policy limit* (the approved-v1 run page).
2. Right rail "Compare with your SOP" → **Use the sample SOP**: 288 of 20,000 characters · 5 sentences
   ([02](m3-02/02-sample-sop-filled.png)).
3. **Compare** at 13:38:33Z. The `sop-map` consumer mapped it with the LLM in 1.4 s; the rows show the
   proposals with "Suggested" ([03](m3-02/03-mapped-suggestions.png)).
4. **Confirm match** on each of the 5 rows, one at a time (there is no bulk control).
5. Gap summary ([04](m3-02/04-gap-summary-2-1-0.png)): **Practised, not written 2** (Check order and
   amount 50 of 50; Legal check 7 of 50), **Written, never practised 1** ("A finance manager signs off
   every refund under 100 before it is paid" → Finance approval when Amount < 100, **0 of 31 cases**),
   **Couldn't match 0**.

## The mapping call, from `forge logs -e development`
```
{"ts":"2026-12-14T13:38:38.101Z","level":"info","event":"llm_call","runId":"ff3fda50-cb5d-41fc-8506-1ccdff055373","outcome":"ok","purpose":"sop","input_tokens":1649,"output_tokens":259,"ms":1392,"attempt":1}
{"ts":"2026-12-14T13:38:38.124Z","level":"info","event":"sop_map","runId":"ff3fda50-cb5d-41fc-8506-1ccdff055373","procedureId":"c93be077-1b5a-4062-ac0d-9cb09846e380","outcome":"mapped","cases":5,"count":5}
```
1,649 + 259 = **1,908 tokens**. Cost at Haiku 5.5 ($0.50 / 1M in, $2.50 / 1M out; `docs/evidence/llm-cost.md`):
1,649 × 0.5e-6 + 259 × 2.5e-6 = **$0.00147**. One paid call; no retries.

## Before / after: admin Health panel
| Number | Before ([01](m3-02/01-health-before.png)) | After ([05](m3-02/05-health-after.png)) | Δ |
|---|---|---|---|
| Recent runs → *Refund over policy limit* (run `ff3fda50…`) tokens | 1,317 | 3,225 | **+1,908** |
| Today's LLM use (UTC day 14 Dec 2026) | 1,317 of 400,000 | 3,225 of 400,000 | **+1,908** |

Both deltas equal the logged `input_tokens + output_tokens` of the mapping call exactly: the tokens are
counted on the procedure's run (`recordRunStep`) and on the daily counter (`addTokens`).

## Site state left
TROD v1 still approved; the sample workspace was not reset. The procedure now holds this SOP
(revision with 5 confirmed matches), which is the storyboard's end state. "Replace SOP" clears it.

## Not part of this AC (logged)
The project home lists the approved procedure as "Draft / Review draft" on this build; logged to BL-01
(owner M3-GATE). M3-02 changes no server code.
