# Trodden

**Turn how your team actually handles a kind of work, proven by its own Jira history, into an approved, versioned procedure that every AI agent follows, and that tells you when practice drifts.**

Trodden is an Atlassian Forge app for Jira, built for Codegeist 2026 (Apps for Business Teams).

> 🚧 In progress. Placeholders name the ticket that fills them.

## Problem

_Filled by M4-02._ Agents improvise procedures, written SOPs rot, and the real procedure, including its exceptions, lives in resolved work history.

## Solution

_Filled by M4-02._ Discover → evidence per step → owner approval → one versioned procedure served to Rovo agents, MCP clients, `skill.md` and Teamwork Graph → drift alerts.

## Why now

_Filled by M4-02._

## Architecture

See [`docs/architecture.md`](docs/architecture.md) for the system design and [`docs/adr/`](docs/adr/) for every decision.

```
Jira UI · Rovo Chat · MCP clients ─► Forge handlers ─► pure domain (mine · rules · replay · render)
                                         │                 ▲
             queue consumers ◄── issue events / reconciler  └── adapters ─► Forge SQL · KVS · Jira REST · Forge LLM · Teamwork Graph
```

## Demo

- Video: _M4-03_
- Installation link and judges' guide: _M4-01_ (`JUDGES.md`)
- Screenshots: _M4-02_

## Future vision

_Filled by M4-02._ See `PROJECT.md` §11 until then.

## How to run

_Filled by M4-02._ Prerequisites: Node 24, `@forge/cli`, an Atlassian developer site (`forge site provision`).

## Licence

[MIT](LICENSE)
