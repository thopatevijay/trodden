# 0011. Authorization on every surface, server side

Status: accepted (2026-12-12, /kickoff Approval 2)

## Context

Custom UI payloads are client-controlled. Work-type names repeat across projects.

## Decision

Resolvers take project and issue IDs only from `req.context.extension`. Only project admins (ADMINISTER_PROJECTS) create procedures and assign owners. Only the owner or a project admin approves, revises or retires. Every read requires BROWSE_PROJECTS for the calling user, using one bulk permission call for lists. No access returns "not found" and never names the owner. Seeding and removal check the site admin as the user on every call.

## Amendment (2026-12-12, M1-03; owner decision recorded on #15)

**Starting discovery** (`startDiscovery`, which also creates the `work_procedure` row if absent) is allowed for a **project admin (ADMINISTER_PROJECTS) or a Jira admin (global ADMINISTER)**, checked as the user through the same bulk `permissions/check`, together with BROWSE_PROJECTS on the context project.

Why: a Jira admin can grant themselves project admin anyway, and on the dev site the site admin holds no ADMINISTER_PROJECTS on the spike project (M0-03 recording `permissions-check-granted.json`).

The policy is `discovery_starter` in `src/handlers/guard.ts`. `project_admin` keeps its original meaning for everything else: owner assignment, approval and retirement. Everyone else sees the same page with no start action.

## Alternatives rejected

UI-only checks; payload IDs.

## Consequences

Small extra permission calls, kept fast by bulk checks.

## Amendment (2026-12-13, M2-08): `read:jira-user`

Owner assignment needs a person picker. Every Jira user-search endpoint needs `read:jira-user`, and so does M3-07's name lookup (`GET /user/bulk`). The scope is added to the manifest.
- **Who can search:** the search (`GET /rest/api/3/user/assignable/search?project=<context project>`) runs as the user, behind the `project_admin` guard (`procedure.searchUsers`).
- **What it returns:** active human accounts only; the recording shows app accounts in the raw result. Each result has its account ID and display name.
- **What is stored:** only the account ID (ADR-0026).

Adding a scope makes the release a major version. The next production deploy is already major because of `report:personal-data`, so it is one `approve_major=true` deploy, and installed sites' admins approve the upgrade once.

## Amendment (2026-12-13, M2-12): the issue panel's BROWSE check is the as-user issue read

`panel.get` (the issue panel) has a budget of **one Jira call** for the p95 ≤ 2 s target. A separate `permissions/check` would double it. So the panel reads its context issue **as the user**: `GET /rest/api/3/issue/{context issue id}`.

**The read is the BROWSE check.** Jira answers 404 to a user without Browse, with the same body as for a missing issue (M0-03 recordings `P7-issue-in-project-without-browse.json` and `P7-issue-nonexistent.json`). Any 401/403/404 becomes "not found". So does an issue whose `fields.project.id` isn't the context project.

**The guard.** The policy is `issue_browse` in `src/handlers/guard.ts`. It admits only a request whose signed context carries an account ID, a project ID and an issue ID. A resolver behind it must do that read before it returns anything. The resolver-map test allows `issue_browse` for `panel.get` only.

Everything else keeps the bulk `permissions/check`.
