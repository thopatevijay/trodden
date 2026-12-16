# Issue panel on v2 with an owner-decides branch, live (#30, PR #118)

Measured on **2026-12-16** on the development environment, build **12.10.0**, deployed with
`forge deploy -e development` from `fix/panel-v2-render-16-12-2026` at 65d21f6. `forge install --upgrade`
reported the site was already at the latest version. The site state is the M3-GATE run 1 sample:
project **TROD**, work type **10259** ("Refund over policy limit"), with **v2 approved** after Watch.
In v2 Legal review is an owner-decides step. Nothing was approved, reseeded or edited for this check.
Below are only issue keys, counts and the app's own output. The screenshots in `.review/panel-v2/live/`
(not committed) are cropped to the Trodden panel: no names, avatars or emails.

## Result

| Check | Panel (TROD-51, $720 Enterprise, at Check) | MCP | Result |
|---|---|---|---|
| Step count | "Now: step 2 of 6", "Check refund amount" | `get-approved-procedure`: 6 steps; `check-case`: "Now: 2. Check refund amount" | PASS |
| Next and its counts | "Finance approval · 11 of 11 cases", "Because Amount is 720 (> 500)" | `check-case`: "Next: 3. If Amount > 500: Finance approval · 11 of 11" | PASS |
| Owner-decides row ahead | "Legal review · Owner decides", with "After Finance approval: Legal review 2 of 11 cases or Refund issued 9 of 11 cases" | `get-approved-procedure`: "4. If the procedure owner decides it applies: Legal review · 7 of 60" (overall served count; the arms are counted at the decision point from the same version graph) | PASS |
| No nesting of Finance approval under "Owner decides" | Finance approval is its own upcoming row (3rd of 6); there is no grouped split row | Finance approval is step 3, a rule step | PASS |
| Step order and labels | Refund request received, Check refund amount, Finance approval, Legal review, Refund issued, Case closed | same 6 labels, same order | PASS |
| Accepted activity | "Also done (accepted from comments, 5 cases): Review the account's prior refunds" under step 1 (done) | the same line under step 1 | PASS |
| Lower-amount item: "Doesn't apply" (TROD-64, $260 Enterprise, at Received) | "Now: step 1 of 6"; Next "Check refund amount 60 of 60"; Finance approval is a muted row: "Doesn't apply (Amount is 260)"; Legal review: "After Check refund amount: Legal review 5 of 60 cases or Refund issued 44 of 60 cases" | `check-case`: "Now: 1. Refund request received", "Next: 2. Check refund amount · 60 of 60" | PASS |

No low-amount item sits at Check on the site (TROD-63 and TROD-64 are at Received), so the muted row
was checked on TROD-64 at Received. The row behaves the same at any position.

## Observation (not a failure)

- On the row ahead, the TROD-64 arms (5 + 44 of 60) do not say where the other 11 went. The "N others
  went to …" note is shown only under Next's split, as the review asked. Adding it to the row ahead
  too is a possible follow-up.

## Screenshots (`.review/panel-v2/live/`, local only)

- `trod-51-panel-top.png`, `trod-51-panel-full.png`: TROD-51 at Check
- `trod-64-panel-doesnt-apply.png`: TROD-64, the muted "Doesn't apply" row

The panel's "MCP client read v2" line reflects the MCP calls made for this check.
