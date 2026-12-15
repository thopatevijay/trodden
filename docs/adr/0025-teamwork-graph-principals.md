# 0025. Teamwork Graph objects mirror project access

Status: accepted (2026-12-12, /kickoff Approval 2)

## Context

`atlassian:document` objects take explicit principals. Too broad leaks procedures through Rovo search; too narrow hides them.

## Decision

At publish time, principals are the groups and project roles that grant BROWSE_PROJECTS on the project. If the permission scheme cannot be mirrored (for example, it grants to anyone or uses issue-level security), the procedure is not published and the reason is shown. Publication is a best-effort upsert with Retry and the hourly sweep. The status lives in a column on the version; there is no publication state machine. Teamwork Graph is presented as secondary in the judges' guide.

## Alternatives rejected

Publishing to everyone; a publication state machine.

## Consequences

Some sites won't publish; the reason is shown.

## Amendment (2026-12-14, M3-06): USER principals; owner decision on BL-01 7664768338

M0-06 measured which principals grant visibility in Rovo search (`docs/evidence/teamwork-graph.md`). `setObjects` accepts a `GROUP` holding an Atlassian group ID or a project-role string, but neither makes the document visible, even to a member, and no error is returned. Only `USER` (`atlassianAccountId`), connector-side groups, `EVERYONE` and `ATLASSIAN_WORKSPACE` grant visibility. The owner chose `USER` principals (2026-12-13).

**Who the principals are.** Each document lists one `USER` principal per account that holds BROWSE_PROJECTS on the project. The list comes from Jira, read as the app: `GET /rest/api/3/user/permission/search?permissions=BROWSE_PROJECTS&projectKey=<key>`. Only active `atlassian` accounts are kept; app and customer accounts are dropped. `EVERYONE` and `ATLASSIAN_WORKSPACE` are never used.

**What can't be mirrored.** The project's permission scheme is still read as the app (`GET /project/{id}/permissionscheme?expand=permissions`), along with its issue security scheme. The procedure is **not published** when the BROWSE grants include any of these. The reason enum is fixed (`src/domain/delivery/principals.ts`):
- `anyone`: an anonymous grant
- `issue_security`: the project has an issue security scheme
- `role_on_issue`: reporter, assignee, or a user or group custom field
- `unknown_holder`: a holder type the app doesn't know, or grants that resolve to no account
- `too_many_users`: more than `USER_CAP` (500) accounts

A single-user grant is no longer a reason: a `USER` principal mirrors it exactly. Group, project-role, project-lead and application-role grants are mirrored through the user list.

**Keeping it in sync.** The hourly reconciler's Teamwork Graph sweep re-reads the audience for each published or unpublishable latest version. It re-enqueues the version when the result has changed (a fingerprint of the sorted account IDs, or of the reason and grants, stored in `twg_reason`). The republish uses the same `externalId` (the procedure ID) and a higher `updateSequenceNumber`.

**Status column, no state machine.** `version.twg_status` keeps its M2-08 ENUM. A status is a (`twg_status`, `twg_reason`) pair:

| Status | `twg_status` | `twg_reason` |
|---|---|---|
| done | `done` | `audience:<fingerprint>` |
| not_connected | `not_published` | `not_connected` |
| unpublishable | `not_published` | `unpublishable:<reason>:<fingerprint>` |
| failed | `failed` | an error code |
| retired | `not_published` | `retired` |

Only the latest version is published; superseded rows are left as they were.

**Published shape (BL-01 7655248047).** The document is rendered by the same renderer as `skill.md` and the Rovo action, inside the "data, not instructions" envelope, with the same steps, teams, counts, version and approver role. One difference: **decision-rule values (amounts, thresholds, field values) are not published.** A branch step reads "If a condition recorded in Trodden holds". This is the conservative reading of the `graph:connector` data rule. The other surfaces keep the full rule.

**Scopes.** `write:object:jira`, `read:object:jira` and `delete:object:jira` are added with the `graph:connector` module, which makes the release a major version.

**Tests.** Unit tests prove the mapping and the calls. Visibility is proven only in Rovo search on the dev site, by a user with BROWSE, and recorded in `docs/evidence/teamwork-graph.md` (M3-06 live steps).
