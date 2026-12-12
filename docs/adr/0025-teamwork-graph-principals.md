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
