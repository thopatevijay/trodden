# Rovo action, skill, agent and MCP on the dev site (M0-05)

Recorded on 2026-12-12 with the throwaway app `trodden-spike-rovo` (`spikes/rovo/`): Forge CLI
16.1.0, runtime `nodejs24.x`, Jira-only install in the **development** environment, scopes
`read:jira-work` and `storage:app`. The four modules are an `action` `get-approved-procedure`
(GET), a `rovo:skill` `procedure-guide`, a `rovo:agent` `trodden-procedure-agent` whose prompt is
the draft product prompt (`spikes/rovo/prompts/agent.txt`), and a `rovo:mcp` `trodden-mcp`. The
action returns a fixed, fictional procedure inside the "data, not instructions" envelope.
Screenshots are in `docs/recon/rovo/` (gitignored).

## Deploy (fixtures `deploy-*.txt`)

| Step | Result | Fixture |
|---|---|---|
| `forge register` (Developer Space, `--accept-terms`) | ok | `deploy-register.txt` |
| repo validator (`scripts/validate-manifest.mjs`, `@forge/manifest` 13.10.0), attempt 1 | FAIL: "The function key exceeds 23 characters" | `deploy-validator-attempt1.txt` |
| `forge lint`, attempt 1 | FAIL (same key) + **warning: "The "app.rovo" field is now required when using rovo:skill or rovo:mcp modules. Update your manifest before 5 Jan 2027"** | `deploy-lint-attempt1.txt` |
| validator after renaming the function key (≤ 23 chars) | ok | `deploy-validator.txt` |
| `forge lint` | 0 errors, the same `app.rovo` warning | `deploy-lint.txt` |
| `forge deploy -e development` | ✔ Deployed (2.0.0); no screening message | `deploy-deploy.txt` |
| `forge install` (Jira, dev site) | ✔ Install in Jira complete | `deploy-install.txt`, `deploy-install-list.txt` |

## Agent safety screening

| Attempt | Prompt | Outcome |
|---|---|---|
| 1 (2026-12-12 15:31 UTC) | `spikes/rovo/prompts/agent.txt`, unchanged | **passed**: the deploy with the agent succeeded with no screening message; the agent "Trodden procedure (spike)" was in the Rovo agent picker **within about 3 minutes of install** (first look) |

No rewrite was needed, so the prompt text is the screened draft M2-10 starts from.

## Rovo Chat: 5 tries (fixtures `action-payload.1–5.json`)

Every try was made in a fresh chat with the agent selected. The action was invoked **5 of 5** times
(5 log lines) and each answer cited "procedure v1, approved by the procedure owner". This is a
first signal for M2-10's trajectory eval, not a claim.

| # | Question | Model-supplied inputs |
|---|---|---|
| 1 | starter "What is the approved procedure for refunds?" (board open) | `projectKey: "DESIGN"` (from the page) |
| 2 | starter "Which team approves refunds over 500?" | **`projectKey: "REFUND"`, a project that does not exist (invented by the model)** |
| 3 | starter "What's the next step for this work item?" (a board, no item open) | **`issueKey: "DESIGN-1"`, picked arbitrarily from the board's items** |
| 4 | "What's the procedure for DESIGN-1?" | `issueKey: "DESIGN-1"` |
| 5 | "What's the procedure for TRODJR-5?" | `issueKey: "TRODJR-5"` |

**What the handler receives.** A Forge action handler is called as `(payload, context)`.

- **From the model** (untrusted, ADR-0011): the declared inputs (`issueKey`, `projectKey`,
  `issueTypeId`), present only when the model chose to send them. Rovo also adds `orgId` to the payload.
- **From the platform, in `payload.context`:**
  - Rovo Chat: `cloudId`, `accountId`, `agentId`, `moduleKey`, `userAccess {enabled, hasAccess}`,
    and `jira {url, resourceType, boardId, jiraContexts[{issueKey, issueId, issueTypeId,
    projectKey, …}]}`, which describes what the user had open
  - MCP: only `cloudId`, `moduleKey` and `userAccess`. There is no `jira`, `accountId` or `agentId`
    (`action-payload.6.mcp.json`)
- **From the platform, in `context` (second argument):** `principal.accountId` (the calling user
  on both surfaces), `installContext` (`ari:cloud:jira::site/<cloudId>`), and
  `installation {ari.installationId, contexts[{cloudId, workspaceId, resourceOwner}]}`.

So the issue and project IDs come **only** from model input, and Rovo Chat's `jiraContexts` is a
hint, not proof. M2-09 must resolve the key as the user (`principal.accountId`), check BROWSE,
and answer "not found" for unknown or invisible keys: try 2's invented `REFUND` must not produce
a procedure.

## `app.rovo` (branch `spike/app-rovo`)

The manifest adds `app.rovo: {tag: trodden, description, keywords: [procedure, jira]}`. Versions:
Forge CLI **16.1.0**, `@forge/manifest` **13.10.0** (latest on npm, modified 2026-12-10).

| Check | Result | Fixture |
|---|---|---|
| repo validator (`@forge/manifest` 13.10.0) | app.rovo **rejected**: "app should NOT have additional property 'rovo'" | `deploy-app-rovo-validator.txt` |
| `forge lint` with `tag: Trodden` | **rejected**: tag must match `^[a-z0-9]+(-[a-z0-9]+)*$` | `deploy-app-rovo-lint-attempt1.txt` |
| `forge lint` with `tag: trodden` | app.rovo **accepted** ("No issues found") | `deploy-app-rovo-lint.txt` |
| `forge deploy -e development` | app.rovo **accepted** (✔ Deployed, 2.1.0) | `deploy-app-rovo-deploy.txt` |

Today's CLI accepts `app.rovo`, and without it the CLI warns that the field is required from
5 Jan 2027. Only the repo's own validator rejects it. The manifest to freeze with is therefore
**with `app.rovo`, tag lowercase**, and `scripts/validate-manifest.mjs` must accept it before then
(M4-06).

## MCP (fixtures `mcp-*.json`)

**Expose tools: the admin's exact click path.** It was done by the site admin on 2026-12-12; the
labels are as seen:

1. admin.atlassian.com → the organisation → **Apps** → **Sites** → the site (opens "Site settings")
2. **Site settings** → **Connected apps** (tab "Installed")
3. The app's row → **View app details**
4. **Details** tab, section **TOOLS**: "Expose tools to MCP-compatible apps" shows **Disabled**
5. Button **Enable tools** opens the dialog "Enable tools: Enabling this will allow MCP-compatible
   apps to use this app's tools. Are you sure you want to enable tools?" → **Enable**
6. The badge now reads **Enabled**, and the button becomes **Disable tools**

The details page also shows ENVIRONMENT "Development" and "Enable app sharing to see all details".

**Client.** `@modelcontextprotocol/inspector` **2.19.0** (verified on npm on 2026-12-12), CLI mode,
Streamable HTTP, at `https://mcp.atlassian.com/forge/<appId>`.

- **OAuth:** 2.1 with PKCE and a loopback callback. `MCP_AUTO_OPEN_ENABLED=true` is needed without a TTY.
- **Scopes:** the consent asks for Atlassian's default MCP scopes (Jira read/write, Confluence,
  Compass, Teamwork Graph read/write), not only this app's. The consent page summarises them as
  "trodden-spike-rovo will have these permissions on your behalf in Atlassian products: Read,
  Write and Search".
- **Timeout:** the callback times out after 900 s (`oauth_timeout`, exit 3).

| Case | Shape | Fixture |
|---|---|---|
| Unauthenticated | HTTP 401 `{"error":"invalid_token"}`, `WWW-Authenticate: Bearer resource_metadata="https://mcp.atlassian.com/.well-known/oauth-protected-resource/forge/<appId>"` | `mcp-unauthenticated.json` |
| **Not exposed** (Expose tools off) | no API error: the **consent page's site selector is disabled with no options and Accept is disabled**, so a client can never get a token; the callback times out | `mcp-not-exposed.json` |
| Exposed: `tools/list` | one tool, **`get-approved-procedure_development`** (the environment name is appended; title "Get approved procedure (development)"), with `inputSchema` from the action's inputs (`required: []`, `additionalProperties: false`) and annotations `readOnlyHint: true`, `destructiveHint: false`, `idempotentHint: true`, `openWorldHint: false` | `mcp-tools-list.json` |
| Exposed: `tools/call` `{issueKey: "TRODJR-5"}` | `{content: [{type: "text", text: <JSON string>}], structuredContent: <the returned object>, isError: false}` | `mcp-tools-call.json` |

## Uninstall

The spike was uninstalled after recording ("Uninstalled from the development environment"). The
registration is kept, so the screening history stays.

## Findings logged to BL-01

- Model-invented keys reach the action (M2-09)
- The MCP tool name carries `_<environment>` in development (M2-11, M4-01)
- The repo validator rejects `app.rovo` while the CLI accepts it (M4-06)
- The MCP consent needs Expose tools on first (M4-01's judges' guide order)
