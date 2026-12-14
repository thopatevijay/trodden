# 0030. The user who loads the sample becomes its project admin

Status: accepted (2026-12-14, BL-01 fix; owner decision: fix in the product, no manual permission change)

## Context

The storyboard says "load sample → approve v1". On a fresh sample the site admin who loaded it cannot approve: `procedure.get` returns `canApprove=false`, because Jira reports no ADMINISTER_PROJECTS for them on the sample project (TROD). [ADR-0011](0011-authorization.md) lets only the procedure owner or a project admin approve, and only a project admin assign an owner. So nobody can approve until someone changes Jira permissions by hand. M0-03 recorded the same for the site admin on TRODJR (`P5-permissions-check-granted.json`: ADMINISTER_PROJECTS → `[]`).

The sample project is already created with the loading admin as **project lead** ([ADR-0021](0021-sample-workspace.md), M0-02 S1). The default permission scheme grants ADMINISTER_PROJECTS to the Administrators **project role**, not to the lead, so being lead is not enough.

## Decision

When a site admin loads, resumes or adopts the sample, the app adds **that user** to the sample project's admin role, as the user, before anything else runs on the project:

1. `GET /rest/api/3/project/{sampleProjectId}/permissionscheme?expand=permissions` lists the project's grants. The candidate roles are the `projectRole` holders of `ADMINISTER_PROJECTS`, by role ID, never by the role's name ([ADR-0024](0024-stable-ids.md)). Other holder types (group, lead, application role) are ignored.
2. `GET /rest/api/3/project/{id}/roledetails?excludeConnectAddons=true` lists the roles a person can hold. The default scheme also grants ADMINISTER_PROJECTS to `atlassian-addons-project-access` (10003 on the dev site), the role that holds app accounts. That role and guest roles are left out. The lowest remaining role ID is used: Administrators (10002) on the dev site. If none remains, nothing is written (`no_role`).
3. `GET /rest/api/3/project/{id}/role/{roleId}` lists the role's actors. If the user is already one, nothing is written (`already`).
4. Otherwise `POST /rest/api/3/project/{id}/role/{roleId}` with `{ "user": [accountId] }` (`added`).

**Inputs.** The account ID comes from `req.context` (the resolver's signed context), never from the payload. The project ID comes from the app's own `sample` row or the tagged project property it created ([ADR-0021](0021-sample-workspace.md)), never from the client. The `sample.*` resolvers stay behind the `site_admin` guard, checked as the user on every call.

**Scopes.** None added. The three reads need `read:jira-work`, and the role write needs `manage:jira-configuration` (both already in the manifest since M2-04). The installation consent and link are unchanged.

**Idempotent and non-fatal.** Read before write, so a rerun (resume, adopt, a retried click) adds nothing twice. The step is three or four calls inside the existing 18 s schema budget. A failure (403, timeout, a bad response) or `no_role` is logged as `sample_admin_grant_failed` with its code and never blocks the load. The admin page's load still works, and the user can be made admin by hand as before.

**Scope of the grant.** Only the sample project, which the app created and tags, and only the user who clicked. Removing the sample deletes the project and the role membership with it.

## What does not change

`project_admin`, `discovery_starter`, `issue_browse` and every BROWSE check keep their meaning. `canApprove` is still computed from Jira's answer to `permissions/check` as the user. Real projects get no grant, and the kill switch is untouched.

## Alternatives rejected

- **Record the loader as the procedure owner of sample procedures.** It adds a sample-only exception to the approve policy. Owner assignment is itself a project-admin action, so it would also need a special path that skips it. Approval would differ between the sample and a real project, so a judge would test a path real users never take.
- **Make the loader project lead.** They already are, and the lead holds no ADMINISTER_PROJECTS under the default scheme.
- **Grant the permission through a new permission scheme.** It adds a sample-owned scheme to create and delete, and changes more Jira configuration than one role membership.
- **Ask the judge to change permissions by hand.** This breaks the storyboard. The owner rejected it.

## Consequences

The admin who loads the sample can assign an owner, approve, revise and retire its procedures, as on any project they administer. Any other user still needs a Jira grant. Evidence: `fixtures/sample-schema/BL01-admin-role-before.json` (the dev site's grants and roles before the fix, recorded read-only), `BL01-admin-role-after.json` (the role after a fresh load), and the BL-01 live proof.
