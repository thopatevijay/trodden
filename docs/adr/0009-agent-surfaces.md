# 0009. One approved procedure, five agent surfaces

Status: accepted (2026-12-12, /kickoff Approval 2)

## Context

The bonus prizes name rovo:agent, rovo:skill and actions, rovo:mcp with skill.md, and Teamwork Graph. Agents improvise when they lack an approved procedure.

## Decision

An `action` named get-approved-procedure (GET; input is an issue key, or a project key plus issue type ID; resolved as the calling user). A `rovo:skill` whose SKILL.md says: fetch, follow, cite the version, refuse if none. A read-only `rovo:agent` with conversation starters. `rovo:mcp` tools `list_procedures`, `get_procedure` and `check_case`. A downloadable `skill.md`. A Teamwork Graph document. All render from one version through one domain function, and return the procedure inside a "data, not instructions" envelope.

## Alternatives rejected

An assignable remote agent via rovo:agentConnector (needs an external server and loses Runs on Atlassian).

## Consequences

The action has a 55 s limit (target p95 ≤ 2 s). rovo:skill and rovo:mcp are Preview. `app.rovo` metadata is needed from 5 Jan 2027 but today's CLI rejects it, so production deploys freeze before 22 Dec and a branch with `app.rovo` is kept ready.

## Update (2026-12-12, M0-05)

`app.rovo` is now **accepted** by `forge lint` and `forge deploy` (Forge CLI 16.1.0), with a lowercase tag matching `^[a-z0-9]+(-[a-z0-9]+)*$`. Without the field, the CLI warns that it is required for `rovo:skill`/`rovo:mcp` from 5 Jan 2027. Only the repo's validator (`@forge/manifest` 13.10.0, the latest on npm) still rejects it, so freeze with `app.rovo` and make `scripts/validate-manifest.mjs` accept it (M4-06). In development, the MCP tool name carries the environment (`get-approved-procedure_development`). The agent passed safety screening on the first deploy. Evidence: [`docs/evidence/rovo-surfaces.md`](../evidence/rovo-surfaces.md); the manifest is on branch `spike/app-rovo`.

