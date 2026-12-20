# Trodden: judges' guide

Trodden reads the resolved work items in a Jira project and finds the procedure the team actually
follows. Each step shows how many cases it was counted from. The owner approves it as a versioned
procedure. Rovo agents, MCP clients and `skill.md` then serve that version, and new work is checked
against it for drift.

This guide takes you from install to every main screen on the built-in sample. It also lists the
numbers you should see, so you can check each one.

Demo video (3:54): https://youtu.be/EtNKTFAAqbg

## Install

**Installation link:** <https://developer.atlassian.com/console/install/8811e08e-b4c6-47b8-8923-166d97e1d09a?signature=AYABeCRyHvH4RoEtpAPaWo8qKqUAAAADAAdhd3Mta21zAEthcm46YXdzOmttczp1cy13ZXN0LTI6NzA5NTg3ODM1MjQzOmtleS83MDVlZDY3MC1mNTdjLTQxYjUtOWY5Yi1lM2YyZGNjMTQ2ZTcAuAECAQB4CxqLTo9l4lqXuFjNim1xJM%2Bp%2F3TVP9xHS2BrU5DRRucBH0karYAEbg2dckiRx77iIgAAAH4wfAYJKoZIhvcNAQcGoG8wbQIBADBoBgkqhkiG9w0BBwEwHgYJYIZIAWUDBAEuMBEEDG8Y%2FmHyemlzy0H6RgIBEIA7IpgVDQtYSFXxC10F6Uc62mCXVGXzFT9s1vR42hLozpmymrdsp1id7skm7qVOWafSJu4B5HCt3T2imlcAB2F3cy1rbXMAS2Fybjphd3M6a21zOmV1LXdlc3QtMTo3MDk1ODc4MzUyNDM6a2V5LzQ2MzBjZTZiLTAwYzMtNGRlMi04NzdiLTYyN2UyMDYwZTVjYwC4AQICAHi9bVMAkme4qVQX1fQHo6ePw3H40A7cGfz7yrmSfBWMXgF5AJQyHTdhar7HaY%2F9IYGJAAAAfjB8BgkqhkiG9w0BBwagbzBtAgEAMGgGCSqGSIb3DQEHATAeBglghkgBZQMEAS4wEQQMfo%2FDkgBPxC1xExrjAgEQgDtUmMtQpDm5DrbTBVDQj3G02uSzfX0nYF9DZAqqF6O0tFABugnyx937pjwXDfj8T3Uaq2iv%2BZevq%2FI0XgAHYXdzLWttcwBLYXJuOmF3czprbXM6dXMtZWFzdC0xOjcwOTU4NzgzNTI0MzprZXkvNmMxMjBiYTAtNGNkNS00OTg1LWI4MmUtNDBhMDQ5NTJjYzU3ALgBAgIAeDYASx0XCjkny4iLV6vz%2BKtEGSGT6kdt0QRpkn6D%2FlVEAcPRvIp4wOLxkfaIahgw2EIAAAB%2BMHwGCSqGSIb3DQEHBqBvMG0CAQAwaAYJKoZIhvcNAQcBMB4GCWCGSAFlAwQBLjARBAwozAImCN%2F0hIswaAMCARCAO20yq8yIsFN6TCdFMSEWyVdhJkzkHQbgTmtlGLp6tGJIuD5QyHbQlsAsPulRqQ1EEpAsnbbQ%2FNUVJLN6AgAAAAAMAAAQAAAAAAAAAAAAAAAAAJShoD5KBOdeBxIMRkRYuVb%2F%2F%2F%2F%2FAAAAAQAAAAAAAAAAAAAAAQAAADIAPfrVzdt21Nb2SlMlbqbPS7emRGXtmLUuBMr7nGfSfgoXheJc4lQ1GXTU5pVNhiXAAnnDqT5GKQIN4byLshG6%2BJ4%3D&product=jira>

1. Open the link while signed in as a **site admin** of your Atlassian site.
2. Install into **Jira only**. Trodden asks for Jira scopes only: no Confluence scope, no licensing.
3. After you select **Install**, the developer console returns to the app page without a success
   message. To confirm the install, open **Jira → Settings (cog) → Apps**: **Trodden** is listed in
   the sidebar. Select it. This is the admin page. The first visit sets up the app's storage; a short
   "Still loading" is normal.

Requirements, checked on our own site:

- Requires a site with Rovo enabled.
- The Rovo agent ("Trodden procedure guide") can take a few minutes to appear in Rovo Chat's agent
  list after an install or upgrade. If it is not there yet, wait a few minutes and search the agent
  list again.
- **Teamwork Graph (optional).** Trodden publishes each approved procedure to Teamwork Graph so Rovo
  Search can find it. That needs a connection, which the site admin makes once per installation:
  1. Open **Atlassian Administration** (admin.atlassian.com). If you have more than one
     organisation, choose your site's organisation.
  2. In the left sidebar, open **Apps → Sites →** your site. This opens **Site settings**.
  3. Select **Connected apps**, then **View app details** on the **Trodden** row.
  4. Open the **Connections** tab. Under **Teamwork Graph connectors**, the row **Trodden
     procedures** shows NOT CONNECTED. Select **Connect**. There is no form to fill in.

  Without the connection, everything else works, and the procedure's history shows
  **"Not connected: how to connect"** instead of **Published**. Once a version is published, Rovo
  Search lists it under the filter **Trodden procedures**. Search indexing is Atlassian's and can take
  a while.
- **MCP (optional).** The Rovo agent, the Rovo action and `skill.md` work without this step. To call
  Trodden's tools from an MCP client, the site admin turns on **Expose tools** first. **Do this before
  you connect a client.** Until tools are exposed, the client's sign-in page has no site to pick and
  **Accept** stays disabled.
  1. Atlassian Administration → **Apps → Sites →** your site → **Connected apps** → **Trodden** →
     **View app details**.
  2. On the **Details** tab, section **TOOLS**, "Expose tools to MCP-compatible apps" shows
     **Disabled**. Select **Enable tools**, then **Enable**. The badge reads **Enabled**.
  3. Connect any MCP client that supports Streamable HTTP with OAuth to
     `https://mcp.atlassian.com/forge/8811e08e-b4c6-47b8-8923-166d97e1d09a`. For example, MCP
     Inspector: `npx @modelcontextprotocol/inspector`, transport **Streamable HTTP**, that URL. Sign in
     and pick your site. The sign-in page lists Atlassian's standard MCP permissions ("Read, Write and
     Search" across Atlassian products). Trodden's own tools only read.
  4. Your client lists three read-only tools: get-approved-procedure, list-procedures and check-case.
     Depending on the client, the name can carry a suffix.

  ![Expose tools: Enabled](docs/screenshots/judges-mcp-expose-tools.png)

Version under test: v1.0.3 (Forge production version 5.5.0, deployed 2026-12-20 11:35 UTC)

## Guided path

Allow about 25 minutes in all. A peer tester on their own Rovo site took about 25 minutes, most of it
waiting for **Load sample** (step 1) and **Simulate new work** (step 10) to finish.

One site-admin account can play every role here: admin, procedure owner and agent user. Screenshots
come from our own run of this path on a clean site. Step wording is written by Claude, so your labels
can be worded a little differently. Every count is counted from Jira's history, so counts never change.

1. **Load the sample.** On the admin page, under **Sample workspace**, select **Load sample**. It
   creates the project **TROD** with resolved "Refund over policy limit" cases and two open items, all
   fictional. Wait for *50 cases created. Fictional data.* If it shows *Creating the sample stopped*
   instead, select **Resume**. If it stops again, select **Remove sample**, wait about a minute, then
   select **Load sample** again.
   ![Sample loaded](docs/screenshots/judges-01-sample-loaded.png)
2. **Find the procedure.** Select **Open sample project**, then **Trodden** in the project's sidebar.
   On "Refund over policy limit", select **Find the procedure**. Then assign yourself as owner
   (**Assign owner**). The draft shows every step with its count, the two splits, the rework exception
   and the outliers.
   ![Draft with 9 of 9 and 7 of 7](docs/screenshots/judges-02-draft-9of9-7of7.png)
   ![Exceptions and outliers](docs/screenshots/judges-02b-draft-exceptions-outliers.png)
3. **Open the evidence.** Select **9 of 9** on the Finance approval split. The popover lists the nine
   work items that matched the condition and took the path.
   ![Evidence popover](docs/screenshots/judges-03-evidence-9of9.png)
4. **Compare the written SOP.** Select **Use the sample SOP** (or paste the text below), then
   **Compare**. Confirm each suggested match. You get the gap summary. It counts confirmed matches
   only, so its numbers can change while you confirm; they settle once each match is confirmed.
   ![SOP gaps](docs/screenshots/judges-04-sop-gaps.png)
5. **Approve v1.** Select **Approve v1** in the footer and confirm. The page reads "Approved v1".
   ![Approve v1](docs/screenshots/judges-05-approve-v1.png)
6. **Ask the Rovo agent.** In Rovo Chat, pick **Trodden procedure guide** and ask
   *How do I process TROD-51? It's the $720 Enterprise refund.* It answers with the approved steps,
   says which splits apply and why, and cites "v1, approved … by the procedure owner".
   ![Agent answer](docs/screenshots/judges-06-agent-v1.png)
7. **Issue panel audit line.** Open TROD-51, then the item's **Apps** menu → **Trodden procedure**. It
   shows "Now: step 2 of 6", the next step with its count and reason, and under **Agents** "Rovo agent
   read v1 at …". The panel shows the latest read only.
   ![Issue panel](docs/screenshots/judges-07-issue-panel-agent-read.png)
8. **MCP and `skill.md`.** If you exposed tools, call get-approved-procedure with
   `{"issueKey": "TROD-51"}`. It returns the same v1 steps, teams and counts as the agent, and the
   issue panel then reads "MCP client read v1 at …". On the procedure page, **Download skill.md**
   saves the same version as a file. If your browser blocks the download, use **Copy skill.md**.
   ![MCP read on the panel](docs/screenshots/judges-08-issue-panel-mcp-read.png)
9. **A work type with no procedure.** Ask the agent *What are the steps for TROD-52?* TROD-52 is a
   Task, which has no approved procedure. The agent answers "There is no approved procedure for this
   work type." and invents no steps. MCP answers `status: none`.
   ![Guard](docs/screenshots/judges-09-guard-no-procedure.png)
10. **Simulate new work.** Back on the admin page, select **Simulate new work**. It resolves new
    sample cases and queues each one to be checked against v1.
11. **Drift alert.** Open the sample project's **Trodden** page. It shows "Drift: 1 open alert". The
    procedure page explains it: Legal review was skipped, with the cases that changed and those that
    followed v1.
    ![Drift badge](docs/screenshots/judges-10-drift-badge.png)
    ![Drift alert](docs/screenshots/judges-11-drift-alert-6-of-10.png)
12. **Revise to v2.** On the alert, select **Revise to v2**. A new run re-reads every resolved case,
    the new ones included. Approve v2. The history then shows v1 and v2 with the changes between them,
    and agents now get v2.
    ![History v1 and v2](docs/screenshots/judges-12-history-v1-v2.png)
    ![Published to Teamwork Graph](docs/screenshots/judges-13-twg-published.png)

## Expected numbers on the sample

Each value below is derived from the sample's ground truth by running Trodden's own domain code. They
are stored in [`docs/evidence/sample-expected.json`](docs/evidence/sample-expected.json), and a test
fails if this table and that file disagree (`npx vitest run test/docs`). If you see a
different number, please tell us which one.

| What you see | Key | Value |
|---|---|---|
| Resolved cases loaded into TROD | `sample_cases_resolved` | 50 |
| Open items left for the demo (TROD-51 refund, TROD-52 Task) | `sample_items_open` | 2 |
| Steps in the draft (and in "Approve v1?") | `draft_steps` | 6 |
| Splits in the draft | `draft_branches` | 2 |
| Request received | `step_received` | 50 of 50 |
| Check amount | `step_check` | 50 of 50 |
| Refund issued | `step_issue_refund` | 50 of 50 |
| Case closed | `step_done` | 50 of 50 |
| Finance approval split: rule | `branch_finance_rule` | Amount > 500 |
| Finance approval split: count | `branch_finance_support` | 9 of 9 |
| Legal review split: rule | `branch_legal_rule` | Account type = Enterprise |
| Legal review split: count | `branch_legal_support` | 7 of 7 |
| Exception: sent back to Check amount and redone | `exception_rework` | 3 of 50 |
| Outliers (rare paths, shown and kept in the count) | `outlier_cases` | 2 of 50 |
| Sentences in the sample SOP | `sop_sentences` | 5 |
| SOP gaps: practised, not written | `sop_practised_not_written` | 2 |
| SOP gaps: written, never practised | `sop_written_never_practised` | 1 |
| The written-never-practised sentence (sign-off under 100) | `sop_written_never_practised_count` | 0 of 31 |
| SOP gaps: couldn't match | `sop_couldnt_match` | 0 |
| SOP sentences that agree with practice | `sop_agrees` | 4 |
| Cases resolved by "Simulate new work" | `simulate_cases` | 10 |
| Of them, cases that skip Legal review | `simulate_skip_legal` | 6 |
| The drift alert: cases in the last 10 that skipped Legal review | `drift_alert` | 6 of 10 |
| The alert threshold (same change in k of the last N) | `drift_threshold` | 3 of 10 |
| Conformance after the simulation ("cases followed v1") | `conformance_after_simulate` | 4 of 10 |
| Cases v2 is found from | `v2_cases` | 60 |
| v2 Finance approval split | `v2_finance_support` | 11 of 11 |
| v2 Legal review: "Owner decides" | `v2_legal_owner_decides` | 7 of 60 |
| Fewest resolved cases before Trodden drafts | `signal_min_cases` | 30 |
| Fewest distinct statuses before Trodden drafts | `signal_min_activities` | 3 |

The SOP numbers assume you confirm every suggested match, as in step 4. The simulation numbers are
for the first **Simulate new work** after v1. Each later batch adds another 10 cases with the same
6-and-4 shape.

## The sample SOP

The product offers this text itself: **Use the sample SOP** on the procedure page fills it in. To
paste it by hand instead:

```text
1. Log every refund request as soon as it arrives.
2. Refunds over 500 need approval from the Finance approvals team.
3. A finance manager signs off every refund under 100 before it is paid.
4. Issue the refund to the original payment method.
5. Close the request once the refund is sent.
```

## What you will not see, and why

- **No durations on sample data.** The sample's history is written when you load it, so its
  timestamps are load-time, not real working time. Trodden shows no durations for the sample.
- **Jira names instead of suggested wording**, when the site's daily LLM limit is reached or an admin
  turns on **Pause LLM and agents** on the admin page (which also stops agent answers). Steps,
  splits and counts don't change. They never come from the LLM.
- **"Not connected" for Teamwork Graph**, until the connection above is made. A project with more than
  500 people who can browse it is shown as "Not published" with the reason.
- **"Not enough signal"**, when a work type has fewer than 30 resolved items or fewer than 3 distinct
  statuses. Trodden refuses to guess a procedure from too little history.
- **No people rated.** Teams come from a Team field. Owners and approvers show as roles ("the procedure
  owner"), not names.

## Cleanup

1. On the admin page, select **Remove sample** and confirm. It deletes project TROD and the fields and
   statuses Trodden created for it, and nothing else. If you created work items in TROD yourself,
   Trodden keeps the project and says so (*has work items Trodden didn't create*): delete or move
   those items in Jira, then select **Try removing again**.
2. Uninstall Trodden from **Atlassian Administration → Apps → Sites →** your site → **Connected
   apps**. The app's stored data is purged on uninstall.

## Evidence

- Discovery accuracy by noise level (step precision and recall, rule recovery):
  [`docs/evidence/discovery-eval.md`](docs/evidence/discovery-eval.md)
- Cross-check against pm4py: [`docs/evidence/pm4py-crosscheck.md`](docs/evidence/pm4py-crosscheck.md)
- Load test in Forge's points model: [`docs/evidence/points-load-test.md`](docs/evidence/points-load-test.md)
- The full storyboard on a clean site, with times, keys and every observed number:
  [`docs/evidence/m3-gate.md`](docs/evidence/m3-gate.md)
- Teamwork Graph publication: [`docs/evidence/teamwork-graph.md`](docs/evidence/teamwork-graph.md)
- Privacy (what is stored, shown and purged): [`docs/evidence/privacy.md`](docs/evidence/privacy.md)
