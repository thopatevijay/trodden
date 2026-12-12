# Budget

Approved ceiling: **$25** for Forge LLM spend across the build and the judging window (to 3 Feb 2027). The owner approved it on issue #2 (M0-00) on 2026-12-12.

## Cost table

| Item | Unit cost | Development (12–22 Dec) | Judging window (22 Dec – 3 Feb) | Notes |
|---|---|---|---|---|
| Forge LLM, Claude Haiku 5.5 | $0.50 / 1M input, $2.50 / 1M output tokens | ≈ $6 | ≈ $4 | billed to the app developer on **every** site, judges' included; no free quota |
| Forge hosting, SQL, KVS, queue | free allowance (**unverified**; M0-04/M0-08 confirm) | $0 | $0 | if the allowance turns out to be paid, the owner re-approves |
| Atlassian dev site (`forge site provision`) | free, 90 days | $0 | $0 | lasts to about 12 Mar 2027 if provisioned now |
| GitHub private repo + Actions | free tier | $0 | $0 | CI ≤ 5 min per PR keeps us inside the free minutes |
| YouTube | free | $0 | $0 | — |
| Marketplace listing (if chosen, M4-05) | free listing | $0 | $0 | no paid licensing on the judged app |
| AI voice-over (only if chosen, P-28) | unknown | TBD | — | needs a separate owner approval |
| **Total** | | **≈ $6** | **≈ $4** | **≈ $10 of the $25 ceiling** |

## Assumptions behind the LLM line

- Development:
  - M0-04 spike ≤ $0.50
  - M2-06 ≤ $0.25
  - live recordings in M3-01 and M3-08 ≈ $0.50
  - trajectory and live evals ≈ $2
  - about 100 discoveries while building (~$0.02 each) ≈ $2
  - slack ≈ $1
- Judging: assume up to 30 judge installs × 5 discoveries × $0.02 ≈ $3, plus slack.
- Per discovery: about 25k input + 2k output tokens on Haiku 5.5 ≈ $0.0175 (ADR-0017).

## Enforcement

- **Per-install daily token cap** (ADR-0013, M2-06): default 400k tokens/day per installation (≈ $0.30). Once it is reached, the app falls back to deterministic labels.
- **Per-run maximum LLM calls** (M2-06).
- **Evals replay recorded fixtures by default.** `TRODDEN_EVAL_LIVE=1` spends real tokens; never set it in CI.
- **Owner review:** check the developer-console usage view at each milestone gate (M0-04 records the path). If spend passes $15, the owner is asked before any further live evals.

## Purchases

None. Everything above is free or pay-per-use within the ceiling.
