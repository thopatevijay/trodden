# 0001. One Forge app as a modular monolith

Status: accepted (2026-12-12, /kickoff Approval 2)

## Context

Trodden has seven modules with one runtime, one data store and one deploy target. Forge Remote would add hosting and egress and lose the Runs on Atlassian badge.

## Decision

One Forge app. `src/domain` is pure TypeScript (mining, rules, replay, render) with no Forge, SDK or I/O imports. `src/adapters` wraps Jira, SQL, LLM, Teamwork Graph, KVS and permissions. `src/handlers` holds resolvers, consumers, triggers, the action and the MCP tools.

## Alternatives rejected

Forge Remote backend service; several Forge apps.

## Consequences

The domain is unit-testable on recorded fixtures. Every vendor sits behind one adapter. A split later means moving adapters, not rewriting the domain.
