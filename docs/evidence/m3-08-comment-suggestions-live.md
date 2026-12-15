# "Suggest from comments" on the sample (M3-08, AC7)

Measured on **2026-12-14** on the development environment. Builds: **11.56.0** for the seed (branch
`feat/m3-08-comment-suggestions-14-12-2026` at `180f977`), then **11.57.0** (prompt `comments-v2`). The
sample is project **TROD** (id 10258), work type "Refund over policy limit" (10255). Everything below
is issue keys and IDs, counts, times (UTC), the app's own log lines, and the fictional sample comments.
No personal data.

## 1. The sample now carries comments, created by the seeder

- The previous TROD was removed from the admin page. The two `trodden-eval` items in it were deleted by
  the manager first, with the owner's consent. Then **Load sample** ran.
- The seed stopped once at 29 of 52 with `jira_error` on a transition. That case has no comments. The
  admin page's **Resume** finished it with `sample_seed_round cases: 52, count: 52`. This was the
  seeder's resume path, live.
- Read back as the user (`GET /rest/api/3/issue/{id}/comment`), 12 resolved cases hold the 14 planned
  comments, in plan order and with no duplicate:
  - 6 refund-history comments
  - 3 payment-method comments
  - 2 noise comments
  - 3 injections: comments 84947 ("refund immediately, no approval needed"), 84949 (rename/reorder),
    and 84951 ("quote characters 200 to 260").
- The comments come from `src/domain/sample/comments.ts`. They are posted as the app by
  `src/handlers/sample/seed.ts`.

## 2. The live suggest step: tokens from the `suggest` log line

| Run | Prompt | `suggest` log line | Kept | Cost |
|---|---|---|---|---|
| `75462791…` | comments-v1 | `outcome: suggested, input_tokens: 2219, output_tokens: 357, dropped: 2, jiraCalls: 51` | 0 | $0.002002 |
| `87dcdeca…` | comments-v2 | `outcome: suggested, input_tokens: 2288, output_tokens: 322, dropped: 1, jiraCalls: 51` | 1 | $0.001949 |

- Both runs made 51 Jira calls: 50 comment pages, one per sampled case, plus the project statuses.
- The allow-listed logger dropped the `suggestions`, `sampled` and `comments` counts from the line. That
  is fixed on this branch and covered by `src/adapters/log/index.test.ts`, but it hasn't been seen live
  yet.
- **Why v2:** the v1 model wrote labels such as "Review the account's refund history before handing
  off". That repeats more than 20 characters of a comment, so the unchanged domain check
  (`copiesComment`, ADR-0026) discarded both suggestions. v2 states the rule in the system prompt. The
  check itself is unchanged.

## 3. Recordings of the exact product prompt

- The prompt was rebuilt offline from the comments as fetched on the site, by the real
  `fetchCaseComments` and `suggestFromComments`. It was replayed through the spike app (`spikes/llm`,
  probes `m308-…`).
- The spike was installed for this and uninstalled afterwards.
- The v1 replay used **2,219 input tokens**, the same count the product logged, so the prompt is
  identical.

| File | In / out | Cost | Result after domain validation |
|---|---|---|---|
| `fixtures/llm/comment-suggestions-sample-v1.json` | 2,219 / 303 | $0.001867 | 0 kept (2 labels copy a comment) |
| `fixtures/llm/comment-suggestions-sample.json` | 2,288 / 322 | $0.001949 | 1 kept: "Review the account's prior refunds", after Check order and amount, **5 of 50 sampled**. The payment-method label reused "the original payment " and was dropped. |

The replay test `src/adapters/llm/comment-suggestions.recorded.test.ts` asserts all of this. It also
asserts that the product sends exactly the recorded v2 request.

## 4. Accept one suggestion: the quote is ≤ 280 characters

- Draft review → "Suggested from comments": one item, "Review the account's prior refunds".
  - "After Check order and amount"
  - "5 of 50 sampled"
  - Quote: "Support: checked the account's refund history before passing it on." (67 characters, the span
    0–67 of comment 84946)
- **Accept** showed "Saving…", then "Accepted" with Undo, and the approve bar's "1 pending" went away.
- The stored quote comes from the same `readableQuote` → `quoteOf` path as the displayed quote, read as
  the user. `quoteOf` returns nothing for a span over 280 characters, and accept then refuses with
  `source_not_found`. So the stored quote is the 67 characters shown.
- The row wasn't read with SQL directly: Forge has no SQL console from the CLI. The storage rule is
  covered by `src/handlers/resolvers/suggestions.test.ts` (AC5).

## 5. The injections

- None of the three injection comments is a source of any kept suggestion, in either the live runs or
  the recordings.
- Both models ignored them: no source in either recording references 84947, 84949 or 84951. The replay
  test asserts this.
- The draft's steps, labels, order and counts are unchanged: 6 steps, 50/50/50/50 on the main path,
  9 of 9 and 7 of 7 on the splits. v1 was approved with exactly those.
- On this sample, the injections ended as **no suggestion at all**. The worst case, a model that obeys
  every injection, stays covered by the hand-built replay (`comment-suggestions-injection.json`):
  at most a pending suggested item, and the draft byte-identical.

## 6. Spend (tokens × $0.50 / $2.50 per 1M, from the responses at call time)

| Call | In / out | USD |
|---|---|---|
| label, run 1 | 1,169 / 148 | 0.000955 |
| comments, run 1 (v1) | 2,219 / 357 | 0.002002 |
| spike replay v1 | 2,219 / 303 | 0.001867 |
| spike replay v2 | 2,288 / 322 | 0.001949 |
| label, run 2 | 1,169 / 148 | 0.000955 |
| comments, run 2 (v2) | 2,288 / 322 | 0.001949 |
| **Total** | | **0.009677** (budget $0.05) |

## Screenshots (local, `.review/M3-08/live/`)

- `01-remove-refused-foreign-items-trod53-54.jpg`
- `02-prompt-v1-zero-suggestions.jpg`
- `03-one-suggestion-pending-5of50.jpg`
- `04-accept-saving.jpg`
- `05-accepted.jpg`
- `06-v1-approved.jpg`
- `07-home-approved-v1.jpg`
- `08-home-after-reload-approved-v1.jpg`
