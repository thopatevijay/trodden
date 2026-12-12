# 0002. Install into Jira only

Status: accepted (2026-12-12, /kickoff Approval 2)

## Context

The rovo:mcp module refuses to expose tools for apps installed into Jira and Confluence (community thread 103670, fix not confirmed). Cross-product `asApp()` calls return 401 "scope does not match". Teamwork Graph connectors are GA for Jira-installed apps.

## Decision

No Confluence scopes. The SOP comparison takes pasted or uploaded text ([ADR-0022](0022-sop-mapping-grammar.md)).

## Alternatives rejected

Jira + Confluence with a linked SOP page.

## Consequences

MCP works on judges' sites. Adding Confluence later is a major upgrade that admins must approve; the trigger is Atlassian marking 103670 fixed.
