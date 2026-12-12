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
