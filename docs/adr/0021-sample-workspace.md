# 0021. A sample workspace that works on an empty judge site

Status: accepted (2026-12-12, /kickoff Approval 2)

## Context

Judges' sites have no refund project. The Jira API cannot backdate history or create users. Admin endpoints can 403 when called `asApp`.

## Decision

"Load sample" on the admin page creates a company-managed business project (key chosen at runtime: TROD, TROD2…) as the admin user, plus global fields Amount, Account type and Team. Plan A seeds a workflow with real statuses; Plan B records steps as changes to a "Stage" select field. M0-02 picks the plan. About 50 cases are seeded from a ground truth through the queue. The team comes from the Team field set at each step. Every object is tagged with a seed index, so seeding resumes, a reinstall adopts or deletes, and "Remove sample" cleans up. "Simulate new work" resolves N post-approval cases (some skipping a step) and enqueues their checks. Timestamps are seed-time, so durations are hidden for sample data.

## Alternatives rejected

Asking judges to import a CSV; relying on the site's seeded demo data (it never appears in Teamwork Graph).

## Consequences

The highest-risk ticket; spiked first.

## Update (2026-12-12, M0-02)

**Plan A** is chosen: the sample project gets real global statuses and its own workflow and scheme, and activities are keyed by status ID. Every step returned 2xx as the site admin (`asUser()`) in two clean runs, the changelog carries status IDs, and teardown removes everything. `asApp()` also succeeded on every admin endpoint. Evidence: [`docs/evidence/sample-schema-plan.md`](../evidence/sample-schema-plan.md).
