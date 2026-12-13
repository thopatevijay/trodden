# 0010. Custom UI with React and Atlaskit

Status: accepted (2026-12-12, /kickoff Approval 2)

## Context

The hero screen needs evidence popovers, branch views and version diffs. Design is 20% of the score.

## Decision

Custom UI (`resource` static build, React 18, Vite, Atlaskit) for the project page, issue panel and admin page. Strict CSP. The issue panel uses a display condition so it only appears for work types that have a procedure. Strings live in an i18n catalogue. axe accessibility checks run in CI. The UI polls run status every 2 s.

## Alternatives rejected

UI Kit (layout limits); Forge Realtime for one progress bar.

## Consequences

Bigger bundle; frontend tickets pass the ui-reviewer design review.

## Amendment (2026-12-13, M2-12): the issue panel's display condition

The panel's `displayConditions` is a Jira expression over a **project entity property**:

```
issue.project.properties.get('trodden.procedures') != null && issue.project.properties.get('trodden.procedures').issueTypeIds.includes(issue.issueType.id + '')
```

- **The property** is `trodden.procedures = { issueTypeIds: string[] }`. It lists the work types that have a current approved version: approved and not retired since.
- **Who writes it:** `src/adapters/jira/properties.ts`, as the app, after `procedure.approve` and `procedure.retire`. It reads the property first and skips the PUT when the set is unchanged.
- **Failures:** the write is best effort and never fails an approval or a retirement. A missed write shows up as a stale panel visibility; the panel then shows its own "No approved procedure" state.
- **Why the project form:** it is one property per project, instead of one per issue. Neither M0-05 nor M0-02 verified an expression on the dev site. The live check (the panel appears on the $720 item and not on a work type without a procedure) belongs to M2-GATE. If the project form fails live, the fallback is an issue entity property written through the same path.
