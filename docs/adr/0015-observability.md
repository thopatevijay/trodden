# 0015. Logs, run table and health panel

Status: accepted (2026-12-12, /kickoff Approval 2)

## Context

There are latency SLOs and the LLM is a paid dependency, but there is no external APM (no egress).

## Decision

Structured JSON logs carry `runId`. The `run` table records step timings, token use and errors. An admin health panel shows recent runs, failures, today's spend and pending publications. The Forge developer console provides invocation metrics.

## Alternatives rejected

External APM.

## Consequences

No cross-tenant tracing until there is a need for it.
