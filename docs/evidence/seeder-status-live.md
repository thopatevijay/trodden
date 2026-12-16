# Seeder never touches statuses it didn't create: live check (PR #117)

Measured on **2026-12-16** (times UTC) on the development environment. App version **12.8.0**, deployed from branch `fix/seeder-shared-status-16-12-2026` at merge commit `d46fbc6` (85abc58 + main 93ee266, which carries #115 and #116). `forge install --upgrade` reported the site already at the latest version.

This file holds issue keys, IDs, counts, the app's own log lines and output. No personal data. The screenshots in `seeder-status-live/` are cropped to the app frame: no names, avatars or emails.

Statuses were read with read-only `GET /rest/api/3/statuses/search` (stored names and descriptions, untranslated) and `GET /rest/api/3/status/6` (translated view). Before the check the manager deleted the two old eval items, so TROD held only sample data (JQL for non-`trodden-sample` items in TROD: 0).

## 1. Before: 71 statuses on the site

| ID | Stored name | Category | Stored description | Note |
|---|---|---|---|---|
| 6 | `Closed` | DONE | `""` | `/status/6`: `untranslatedName: "Closed"`; the translated description is Jira's default text |
| 10436 | `NEW` | TODO | `""` | created by #114's seed, tag lost to the upsert |
| 10437 | `CHK-AMT` | IN_PROGRESS | `""` | #114 sample |
| 10438 | `FIN APPR` | IN_PROGRESS | `""` | #114 sample |
| 10439 | `LEGAL RVW` | IN_PROGRESS | `""` | #114 sample |
| 10440 | `REFUND ISSUED` | IN_PROGRESS | `""` | #114 sample |

No other status on the site has a sample-like name or a `trodden` description. Sample project: TROD, id 10261.

## 2. Remove the #114 sample: PARTIAL (status 6 safe; NEW 10436 kept)
- Admin page → Remove sample → confirm. `sample.remove` ok (760 ms) at 08:38:05; `sample_removed projectId: 10261, count: 16` at 08:38:32.
- Log: `sample_remove_foreign_status projectId: 10261, objectId: 10436` at 08:38:26. **No skip line for status 6**: it was never recorded.
- After: 67 statuses. Deleted: 10437, 10438, 10439, 10440. **Kept: 10436 `NEW`** and 6 (`Closed`, DONE, `""`, unchanged).

**Why 10436 stayed.** The read-before-delete guard refuses any reserved name before it looks at the tag (`looksLikeSampleStatus` → `isReservedStatusName("NEW")` is true, `src/domain/sample/refund-ground-truth.ts:58`), and the tag was already wiped by the #114 upsert. So the guard can't tell #114's `NEW` from Jira's built-in "New" and leaves it, as designed. It is now an orphan global status, used by no sample workflow. Deleting it is an owner decision (Jira admin → Statuses → `NEW`, id 10436), or a code change that trusts a recorded ID for reserved names, which the amendment rules out on purpose.

## 3. First load: PASS
- `sample.load` ok (12,967 ms) at 08:39:27; `sample_seed_round projectId: 10262, cases: 52` at 08:39:58. No `status_taken`, no `foreign_status`.

| Activity | ID | Stored name | Category | Description |
|---|---|---|---|---|
| received | 10441 | `REQ IN` | TODO | Created by Trodden for its sample workspace (trodden-sample). Fictional data. |
| check | 10442 | `CHK-AMT` | IN_PROGRESS | same |
| financeApproval | 10443 | `FIN APPR` | IN_PROGRESS | same |
| legalCheck | 10444 | `LEGAL RVW` | IN_PROGRESS | same |
| issueRefund | 10445 | `REFUND ISSUED` | IN_PROGRESS | same |
| done | 10446 | `CASE CLOSED` | DONE | same |

- Jira keeps the description passed in the workflow create.
- Status 6 after: `Closed`, DONE, `""`. No `(TROD)` status.
- Project 10262 statuses (all issue types): exactly 10441–10446.
- Counts by JQL on the event log: 52 items, 50 in `CASE CLOSED`; `status WAS FIN APPR` 9; `status WAS LEGAL RVW` 7; `CHANGED FROM CASE CLOSED TO CHK-AMT` 3.

## 4. Second reseed: PASS
- Remove: `sample.remove` ok (595 ms) at 08:41:10; `sample_removed projectId: 10262, count: 17` at 08:41:34; **no** `sample_remove_foreign_status`. After: 67 statuses; 10441–10446 deleted; status 6 unchanged.
- Load: `sample.load` ok (11,110 ms) at 08:42:24; `sample_seed_round projectId: 10263, cases: 52` at 08:42:54.

| Activity | ID | Stored name | Category | Description |
|---|---|---|---|---|
| received | 10447 | `REQ IN` | TODO | Created by Trodden for its sample workspace (trodden-sample). Fictional data. |
| check | 10448 | `CHK-AMT` | IN_PROGRESS | same |
| financeApproval | 10449 | `FIN APPR` | IN_PROGRESS | same |
| legalCheck | 10450 | `LEGAL RVW` | IN_PROGRESS | same |
| issueRefund | 10451 | `REFUND ISSUED` | IN_PROGRESS | same |
| done | 10452 | `CASE CLOSED` | DONE | same |

- 73 statuses. Against the before snapshot: only 10437–10440 gone, only 10447–10452 new. No status name contains `(`. Status 6: `Closed`, DONE, `""`; `/status/6` `untranslatedName: "Closed"`. 10436 still `NEW`.
- Project TROD, id 10263; work type "Refund over policy limit" id 10258. Project statuses: exactly 10447–10452.
- The board shows the stored names; none are translated (`board-columns.png`).
- Counts by JQL: 52 items (0 without `trodden-sample`), 50 resolved; Finance approval 9; Legal review 7; reopened 3.

## 5. Discovery and approve v1: PASS
Run `ed07759e-04ef-4e95-b579-73632bbb355a` from the project home; "Suggest from comments" off. Log: `label_applied steps: 6, dropped: 0, merges: 0`; `label outcome: drafted, labelSource: llm`.

Counts (`draft-1-top.png`, `draft-2-splits.png`, `draft-3-end.png`) match the ground truth: from 50 resolved cases; 1 · 50/50; 2 · 50/50, reopened in 3 cases; Amount > 500 → Finance approval 9 of 9, otherwise 41 of 41; Account type = Enterprise → Legal review 7 of 7, otherwise 43 of 43; 3 · 50/50; 4 · 50/50. Exception "Sent back to CHK-AMT and redone" 3 of 50; outlier (both approvals) 2 of 50.

| Step | LLM wording | "Jira status:" line |
|---|---|---|
| 1 | Request received | REQ IN |
| 2 | Check amount | CHK-AMT |
| 2a | Finance approval | FIN APPR |
| 2b | Legal review | LEGAL RVW |
| 3 | Refund issued | REFUND ISSUED |
| 4 | Case closed | CASE CLOSED |

Every pair differs. Teams: Support (1, 2), Finance approvals, Legal ops, Finance (3, 4).

Owner assigned (the site admin), no label edited, Approve v1. Dialog (`approve-v1-dialog.png`): "6 steps, 2 splits, 1 exception"; **"6 suggested by LLM, 0 edited by you, 0 Jira names"**; Left out: Nothing. Logs: `procedure.preview` ok (503 ms), `procedure.approve` ok (1,183 ms), `twg_publish outcome: done, versionN: 1` (1,480 ms).

## 6. Eval items recreated: PASS
Field IDs from `/rest/api/3/issue/createmeta/10263/issuetypes/10258`: Amount `customfield_10952`; Account type `customfield_10953` (Enterprise 10750, Business 10751); Team `customfield_10954` (Support 10753). Created with `POST /rest/api/3/issue` (201 each), read back with JQL `project = TROD AND labels = trodden-eval`.

| Key | Summary | Amount | Account type | Team | Label | Status |
|---|---|---|---|---|---|---|
| **TROD-53** (68188) | Refund over policy limit: $640 Business account | 640 | Business | Support | `trodden-eval` | REQ IN |
| **TROD-54** (68189) | Refund over policy limit: $260 Enterprise account | 260 | Enterprise | Support | `trodden-eval` | REQ IN |

Demo items: **TROD-51** (68186) "Refund over policy limit: $720 Enterprise account", CHK-AMT, 720, Enterprise, Support; **TROD-52** (68187) "Vendor payment exception", REQ IN.

## 7. LLM spend
| Purpose | Log line | Cost (Haiku 5.5: $0.50 / 1M in, $2.50 / 1M out) |
|---|---|---|
| label | `llm_call purpose: label, input_tokens: 1188, output_tokens: 149` | $0.000967 |
| **Total** | one call in the whole check | **$0.0010** (budget ≤ $0.02) |

## Findings
- **#114's `NEW` (10436) survives removal.** See §2. It is harmless to Trodden (no sample workflow uses it), but it is a leftover global status on the dev site. Owner decision: delete it by hand, or leave it.
- **Not measured:** the stored names of the other 65 pre-existing statuses were compared by ID only, not by name. The fix keeps them out of the workflow payload (`foreign_status`), and none changed category or picked up the tag.

## Site state left
- TROD (10263) at **v1**, owner-approved from run `ed07759e…`, 6 LLM-sourced labels, no edits, published to Teamwork Graph.
- Eval items TROD-53, TROD-54; demo items TROD-51, TROD-52.
- Dev site at 12.8.0 from `d46fbc6`. Status 6 untouched throughout. `DEV_SITE_LOCK` not touched.
