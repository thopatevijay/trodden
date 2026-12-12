# 0011. Authorization on every surface, server side

Status: accepted (2026-12-12, /kickoff Approval 2)

## Context

Custom UI payloads are client-controlled. Work-type names repeat across projects.

## Decision

Resolvers take project and issue IDs only from `req.context.extension`. Only project admins (ADMINISTER_PROJECTS) create procedures and assign owners. Only the owner or a project admin approves, revises or retires. Every read requires BROWSE_PROJECTS for the calling user, using one bulk permission call for lists. No access returns "not found" and never names the owner. Seeding and removal check the site admin as the user on every call.

## Alternatives rejected

UI-only checks; payload IDs.

## Consequences

Small extra permission calls, kept fast by bulk checks.
