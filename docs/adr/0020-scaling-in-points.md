# 0020. Scaling is modelled in Jira points

Status: accepted (2026-12-12, /kickoff Approval 2)

## Context

Since 2 March 2026, Jira rate-limits apps to 65k points per hour across all tenants. Points include returned objects, not just calls.

## Decision

M0-03 measures the points cost of `search/jql` and `changelog/bulkfetch` on real data. This ADR is then updated with the arithmetic. Controls: a discovery lease, minimal `fieldIds`, comments only when suggestions are enabled (sampled ≤ 50), batched conformance fetches, and an application for a per-tenant tier before about 500 active sites.

## Alternatives rejected

Counting calls.

## Consequences

The scaling claim is published only with measured numbers.
