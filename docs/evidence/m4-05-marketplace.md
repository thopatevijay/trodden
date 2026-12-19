# M4-05 · Marketplace bonus: the listing copy (2026-12-17)

## Decision

The owner chose **yes**: free listing, worker may run `forge register` (comment on #48,
2026-12-17). No `licensing` on either app.

## The copy

| Item | Value |
|---|---|
| Branch | `marketplace/listing` (pushed) |
| Base | `371e384` (M3-GATE merge, PR #119). `v1.0.0` is not tagged yet (M4-06 has not run) |
| Commit | `a9d3e86` `chore(marketplace): listing copy uses its own app ID (M4-05)` |
| Listing copy app ID | `ari:cloud:ecosystem::app/2d82cb7d-a361-4c08-bf23-571db0dbdd9b`, Developer Space `trodden` (`070e7ad3-…`), environments production, staging, development |
| Judged app ID (unchanged) | `ari:cloud:ecosystem::app/8811e08e-b4c6-47b8-8923-166d97e1d09a` |

`forge register "Trodden" --non-interactive -s 070e7ad3-fae0-47a7-9bf6-9401496ade27 --accept-terms`
registered the app. The CLI also refolded and stripped comments in `manifest.yml`, so that edit was
discarded and only the `id:` line was changed (BL-01 7791332796). Diff against the base:

```
$ git diff --stat 371e384 marketplace/listing
 manifest.yml | 2 +-
 1 file changed, 1 insertion(+), 1 deletion(-)
```

`forge lint` on the copy (UI not built): one error, `missing resource 'static/ui/build'` (the
build step creates it, same as the judged app), and the known `app.rovo` warning (ADR-0009).

## Licensing and judged app

```
main licensing lines: 0
origin/main licensing lines: 0
marketplace/listing licensing lines: 0
```

## Production deploy of the copy

**Not done by the worker.** The documented route (`deploy.yml` production job) refuses any ref other
than `refs/heads/main` (`scripts/deploy-guard.sh approval`), and standing approval 3 forbids a local
production deploy. Owner step in the blocked note on #48 (BL-01 7791332077).

## What "listed" means (checked 2026-12-17)

- Rules §4 (saved 2026-12-12): Best Marketplace app is "published to the Marketplace or submitted for
  listing"; evidence is the listing link or the review ticket.
- Organiser update 47933: "Submit your listing early so the review ticket link is ready when you
  submit."
- Forum thread 46156: judges install "an unlicensed copy of the app (same code, separate app ID)";
  "the version submitted for listing needs to include the features you are submitting."
- **So:** a submitted listing with its review ticket link counts; Marketplace approval is not needed
  by the deadline. Submit before 22 Dec 2026.
- The live re-fetch of the Devpost pages on 2026-12-17 returned HTTP 403 (automated fetches are
  refused), so the quotes above are the 2026-12-12 saved copies. The owner re-reads the bonus section
  in a browser before submitting.

## Listing draft

The listing copy is kept in the owner's private outreach notes (gitignored, never tracked), with assets: logo 144×144, banner 1120×548, three highlights and six
screenshots at 1840×900 (from `docs/screenshots/judges-*`). The owner submits it in the partner
console (vendor 116774658).
