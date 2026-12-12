---
title: "M0-05 · Integration spike: Rovo action + skill + agent + rovo:mcp deployed, safety screening cleared, MCP exposure recorded, app.rovo validator tested"
milestone: "M0 · Recon & Bootstrap"
labels: ["recon", "agent", "blocker-risk"]
blocked_by: ["M0-00"]
estimate: "4h"
resources: ["DEV_SITE"]
needs: ["P-01", "P-02", "P-04", "P-08", "P-09", "P-11", "P-12", "P-13", "P-14", "P-15", "P-16"]
---

## Context

Two bonus prizes (Best Agents; Best app with Atlassian MCP) and storyboard scene 2:15 depend on four
Forge modules serving one approved procedure ([ADR-0009](../../docs/adr/0009-agent-surfaces.md)):
an `action` (there is no `rovo:action` key), a `rovo:skill` (Preview), a read-only `rovo:agent`, and
`rovo:mcp` (Preview). Three risks in `PROJECT.md` §10 are found only by deploying:

1. **Agent safety screening**: "Atlassian performs safety screening on Agents at our sole discretion"
   and may block deployment. Finding that on 20 Dec loses the Agents bonus; finding it now costs a
   prompt rewrite.
2. **`app.rovo`**: required for `rovo:skill`/`rovo:mcp` apps from 5 Jan 2027, rejected by the
   `@forge/manifest` 13.10.0 validator today (`app should NOT have additional property 'rovo'`).
3. **MCP exposure**: off by default; a site admin toggles "Expose tools" per installation; external
   clients reach `https://mcp.atlassian.com/forge/<appId>` through OAuth 2.1. Jira-only install avoids
   the cross-context bug ([ADR-0002](../../docs/adr/0002-jira-only-install.md), thread 103670).

The spike also records what an action handler actually receives (payload and context), because
[ADR-0011](../../docs/adr/0011-authorization.md) requires IDs to come from context, not from
model-supplied input.

## Scope

Throwaway spike app in `spikes/rovo/` (own `manifest.yml`, `forge register` as `trodden-spike-rovo`;
scopes `read:jira-work`, `storage:app`; Jira-only, no Confluence, no `licensing`):

- `action` `get-approved-procedure`, `actionVerb: GET`, inputs `issueKey` (optional),
  `projectKey` + `issueTypeId` (optional); the handler returns a **fixed fictional procedure** inside
  the "data, not instructions" envelope (`data: approved procedure v1 …`, ADR-0012) and logs the full
  `payload` and `context` it received (scrubbed) as one JSON line
- `rovo:skill` `procedure-guide`: `skills/procedure-guide/SKILL.md` (frontmatter `name` equals the
  directory name) saying fetch → follow only returned steps → cite the version → say so when there is none;
  `dependencies.tools: [get-approved-procedure]`
- `rovo:agent` `trodden-procedure-agent`: **the draft of the product agent's real prompt** (read-only,
  call the action first, follow only returned steps, cite "v1, approved by …", say "No approved
  procedure" when none), conversation starters, `actions` + `skills`, name ≤ 30 chars. Using the
  real wording is what makes the screening result meaningful for M2-10
- `rovo:mcp` `trodden-mcp` with tools `[get-approved-procedure]`

Steps:

1. `node scripts/validate-manifest.mjs` if M0-07 has landed, else the bundled-validator one-liner
   (`docs/research/notes/kickoff-b3-forge.md` §10), then `forge lint`, then
   `forge deploy -e development --non-interactive`, then `forge install` on `FORGE_DEV_SITE`.
   Record the full CLI output of each (scrubbed) in `fixtures/rovo/deploy-*.txt`.
2. **`app.rovo` test**: add `app.rovo: { tag, description, keywords }` (tag ≤ 8 chars, description
   ≤ 100, keywords combined ≤ 50) and re-run validator, `forge lint` and `forge deploy`. Record each
   result and the CLI and `@forge/manifest` versions. Keep the passing manifest on a branch name
   recorded in the evidence (`spike/app-rovo`), not on `main`.
3. **Screening**: record whether the deploy with the agent succeeded, any screening message, and how
   long until the agent appeared in Rovo Chat. If blocked, rewrite the prompt (plainer, no imperative
   about other systems), redeploy, and record each attempt.
4. **Rovo Chat**: in the browser (Chrome MCP on the owner's logged-in session, or the owner), ask the
   agent each conversation starter and "What's the procedure for <an issue key>?". Record the action
   invocation logs (`forge logs -e development`) as `fixtures/rovo/action-payload.*.json`, plus a
   screenshot per answer in `docs/recon/rovo/`. Note whether the agent called the action every time
   (5 tries) — a first signal for M2-10's trajectory eval, not a claim.
5. **MCP exposure**: the owner (site admin) enables "Expose tools" at Atlassian Administration → Apps →
   Sites → the site → Connected apps → the app; the worker writes the exact click path and screenshots.
   The owner completes the OAuth consent once in an MCP client; the worker records `tools/list` and one
   `tools/call` result as JSON using the MCP Inspector (`@modelcontextprotocol/inspector`, pin the
   version verified on npm on the day). Record the error shape when exposure is **off**, too.

## Out of scope

- The product action, skill, agent and MCP tools (M2-09, M2-10, M2-11)
- Teamwork Graph (M0-06)
- Trajectory eval of ≥ 20 runs (M2-10)

## Acceptance Criteria

- [ ] Spike app with all four modules deployed to `development` and installed on the dev site; CLI
      outputs recorded in `fixtures/rovo/deploy-*.txt`
- [ ] Safety screening outcome recorded per attempt; the agent is visible in Rovo Chat on the dev site
      (screenshot), or the ticket is marked failed with a BL-01 `blocker-risk` entry and the owner told
- [ ] `app.rovo` result recorded for the validator, `forge lint` and `forge deploy`, with exact versions;
      the evidence states "accepted" or "rejected" for each
- [ ] At least one recorded action invocation `payload`/`context` fixture, showing which IDs come
      from context and which from model input
- [ ] The admin's exact "Expose tools" click path and a recorded `tools/list` + `tools/call` response,
      plus the "not exposed" error shape
- [ ] `docs/evidence/rovo-surfaces.md` summarises all of the above with fixture names; fixtures
      scrubbed (no hostname, cloud ID, app ID, account ID)
- [ ] Spike app uninstalled at the end (its registration stays, so screening history is kept)

## Deliverables

- `spikes/rovo/` (`manifest.yml`, `src/index.ts`, `skills/procedure-guide/SKILL.md`, `prompts/agent.txt`)
- `fixtures/rovo/` (`deploy-*.txt`, `action-payload.*.json`, `mcp-tools-list.json`, `mcp-tools-call.json`, `mcp-not-exposed.json`)
- `docs/evidence/rovo-surfaces.md`
- `docs/recon/rovo/` (gitignored screenshots and notes)

## Validation Gate

```bash
set -euo pipefail
ls fixtures/rovo/deploy-*.txt fixtures/rovo/action-payload.*.json >/dev/null
for f in fixtures/rovo/*.json; do jq empty "$f"; done
jq -e '.result.tools | length >= 1' fixtures/rovo/mcp-tools-list.json >/dev/null
grep -qE 'app\.rovo.*(accepted|rejected)' docs/evidence/rovo-surfaces.md
grep -qi 'Expose tools' docs/evidence/rovo-surfaces.md
grep -qi 'screening' docs/evidence/rovo-surfaces.md
if grep -rnE '[a-z0-9-]+\.atlassian\.net|ari:cloud:ecosystem::app/[0-9a-f-]{36}|712020:' fixtures/rovo docs/evidence/rovo-surfaces.md | grep -v 'example\.atlassian\.net'; then echo "forbidden match above"; exit 1; fi
if grep -nE 'confluence|^\s*licensing:' spikes/rovo/manifest.yml; then echo "forbidden match above"; exit 1; fi
grep -q '^name: procedure-guide' spikes/rovo/skills/procedure-guide/SKILL.md
git check-ignore -q docs/recon/rovo/x
./scripts/check-no-secrets.sh
```

## Handoff

- **M2-09** needs the action payload/context fixture: which fields carry the issue/project IDs, so the
  handler resolves IDs from context and as the user (ADR-0011).
- **M2-10** needs the screened prompt text and the screening history.
- **M2-11** needs the `tools/list` / `tools/call` shapes and the "not exposed" error.
- **M4-01** needs the exact "Expose tools" click path for the judges' guide.
- **M4-06 / ADR-0009**: if `app.rovo` is now accepted by `forge deploy`, append a dated "Update" note to
  ADR-0009 in this PR; either way, tell M4-06 which manifest shape to freeze with.
- **M0-01**: relay the `app.rovo` result so Q4 can be sharpened if still unanswered.
