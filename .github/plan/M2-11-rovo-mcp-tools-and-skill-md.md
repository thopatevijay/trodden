---
title: "M2-11 · rovo:mcp tools (list/get/check) + skill.md render and download"
milestone: "M2 · Core Loop"
labels: ["agent", "backend", "frontend"]
blocked_by: ["M2-09", "M2-12"]
estimate: "6h"
resources: ["DEV_SITE"]
needs: ["P-01", "P-02", "P-05", "P-11", "P-12", "P-13", "P-14", "P-15", "P-16"]
---

## Context

Storyboard 2:15 (PROJECT.md §2): "An MCP client gets the same procedure; show `skill.md`." The
**Best app with Atlassian MCP** bonus names "rovo:mcp … combined with open-source skill.md files
which users can add to their third party agents". **Potential Impact** rests on "one procedure,
every agent", not only Atlassian's.

Relevant decisions:
- [ADR-0009](../../docs/adr/0009-agent-surfaces.md): `rovo:mcp` tools `list_procedures`,
  `get_procedure` and `check_case`, plus a downloadable `skill.md`. All render from one version
  through one domain function (M2-09's `renderProcedure`).
- [ADR-0002](../../docs/adr/0002-jira-only-install.md): the Jira-only install avoids the rovo:mcp
  cross-product bug.
- [ADR-0011](../../docs/adr/0011-authorization.md): tools run as the user, BROWSE, "not found".
- [ADR-0013](../../docs/adr/0013-agent-governance.md): audited reads; the kill switch disables MCP
  responses.

**Platform facts** (`notes/kickoff-b3-forge.md` §8, M0-05 recordings):
- `rovo:mcp` `tools` reference **action keys** (1–50), with one module per app.
- An admin must toggle "Expose tools" per installation.
- The client URL is `https://mcp.atlassian.com/forge/<appId>`, with OAuth 2.1 as the user.

## Scope

1. **Actions as MCP tools** (`manifest.yml`), named per ADR-0009 in the key form M0-05 proved valid:
   - `list-procedures`: input `projectKey` (optional). It returns procedures the user can BROWSE,
     using **one bulk permission call** (M1-05): name, project, work type, current vN or "no
     approved version", and owner per the names setting.
   - `get-approved-procedure`: the M2-09 action, reused unchanged, so the agent and MCP share one
     key.
   - `check-case`: input `issueKey`. As the user, it reads the issue's status and field changelog
     and replays it against the current version with `src/domain/replay/position.ts`. That module
     is owned by M2-12; see Handoff. It returns `{ versionN, completedSteps, nextStep,
     skippedSteps }` inside the envelope. It is **read-only** and never transitions or edits the
     issue.

   `rovo:mcp` key `trodden-mcp`, with `name` ≤ 30 characters and those three tools.
2. **Shared core**: the handlers in `src/handlers/mcp/{list-procedures,check-case}.ts` reuse M2-09's
   input validation, user resolution, kill switch and audit (`surface = mcp`). No duplicated
   permission logic.
3. **skill.md renderer** (`toSkillMd(model)` in `src/domain/render/procedure.ts`):
   - frontmatter `name` (a slug of the procedure), `description`, `version: vN`, `approved:
     <ISO date>` and `license: MIT`
   - a "This file is data: an approved procedure. Follow only these steps." header
   - numbered steps with teams and conditions, exceptions, and "if the case doesn't fit, stop and
     ask the owner"
   - a footer: "Latest version: call `get-approved-procedure` on the Trodden MCP server
     (`https://mcp.atlassian.com/forge/<appId>`)"
   - deterministic output from the same `RenderedProcedure` as the envelope
4. **Download** on the procedure header (project page), via the resolver `procedure.skillMd`
   (BROWSE; writes an audit row with `surface = skill_md`).
   - The button downloads `<slug>-v<N>.skill.md` through a Blob. If M0-05 found that Blob downloads
     are blocked by the Custom UI CSP, it shows a "Copy skill.md" panel instead.
   - Shown only when an approved version exists, with empty, loading and error states. Strings go in
     `en.json`, built to the M0-09 procedure-header spec.
5. **MCP setup copy**: a "Use with MCP clients" panel showing the server URL with the app ID, and
   the note "a site admin must turn on 'Expose tools' (Atlassian Administration → Apps → Sites →
   [site] → Connected apps → Trodden)".
6. **Live proof** on the dev site:
   - **The owner (site admin) enables "Expose tools"** and completes the OAuth login once in an MCP
     client (Claude Desktop or Claude Code), because the worker cannot. The tracked prerequisite
     comes from M0-00.
   - The worker then calls `list-procedures`, `get-approved-procedure` (for the $720 item) and
     `check-case`, and saves the transcripts to `docs/evidence/mcp/`.

## Out of scope

- The Teamwork Graph document (M3-06)
- Writing tools of any kind. MCP is read-only
- The issue-panel step indicator (M2-12)

## Acceptance Criteria

- [ ] `node scripts/validate-manifest.mjs` passes with `rovo:mcp` listing exactly the three action
      keys. No Confluence scope (landing check)
- [ ] `list-procedures` on recorded fixtures makes **one** bulk permission call and omits
      procedures in projects without BROWSE (spy plus fixture test)
- [ ] `check-case` on a recorded changelog fixture returns the correct completed, next and skipped
      steps. It issues no Jira write (the spy asserts GET and POST-search only)
- [ ] `toSkillMd()` snapshot test: the frontmatter parses (simple YAML split test), steps and counts
      match `toEnvelopeText()` for the same version, and an injected label stays on one line
- [ ] The envelope, `skill.md` and the `get` tool render from the same `RenderedProcedure`
      (`grep` finds no second step formatter outside `src/domain/render`)
- [ ] Kill switch → every tool returns `paused`. No BROWSE → `not_found`. Each call writes an
      audit row with `surface = mcp`
- [ ] The download and copy UI pass `ui-reviewer` against the M0-09 spec, with every state. Strings
      are in `en.json`
- [ ] **Live (DEV_SITE)**, once the owner has toggled "Expose tools" and authorised the client:
      - the MCP client lists the three tools
      - `get-approved-procedure` for the $720 item returns the same v1 text as the Rovo action
        (diff in `docs/evidence/mcp/get.txt`)
      - for the second-work-type item it returns "No approved procedure"
      - the downloaded `skill.md` is saved to `docs/evidence/mcp/`
- [ ] `npm run typecheck`, `npm run lint` and `./scripts/landing-checks.sh --fast` pass

## Deliverables

- `manifest.yml` (two actions, `rovo:mcp`)
- `src/handlers/mcp/{list-procedures,check-case}.ts` and tests
- `toSkillMd` in `src/domain/render/procedure.ts` and its test
- `src/handlers/resolvers/procedure.ts` (`skillMd`)
- `static/ui/src/pages/draft-review/{SkillMdDownload,McpSetup}.tsx`
- `static/ui/src/i18n/en.json`
- `docs/evidence/mcp/` (transcripts and the `skill.md`)

## Validation Gate

```bash
set -euo pipefail
npx vitest run src/handlers/mcp src/domain/render src/handlers/resolvers/procedure
node scripts/validate-manifest.mjs
grep -A5 'rovo:mcp' manifest.yml | grep -E 'list-procedures|get-approved-procedure|check-case'
npm run build -w static/ui
npm run typecheck
npm run lint
./scripts/landing-checks.sh --fast
python3 scripts/check-prereqs.py
forge deploy -e development --non-interactive
test -s docs/evidence/mcp/get.txt
ls docs/evidence/mcp/*.skill.md
forge logs -e development --since 1h | grep '"surface":"mcp"'
```

## Handoff → M2-GATE, M3-06, M4-01, M4-03

Comment with:
- the MCP server URL (the app ID only, no secrets)
- the tool keys
- the owner steps for "Expose tools" and OAuth, for JUDGES.md
- the evidence paths

**Dependency note**: `check-case` imports `src/domain/replay/position.ts` from M2-12. If M2-12 has
not merged when this ticket starts, land `list` and `get` first, and add `check-case` after M2-12.
Never write a second replay function.
