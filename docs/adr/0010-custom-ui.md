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
