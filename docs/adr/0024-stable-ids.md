# 0024. Stable IDs, names resolved when read

Status: accepted (2026-12-12, /kickoff Approval 2)

## Context

Renamed statuses or issue types would flood false drift alerts or orphan procedures.

## Decision

Activities are keyed by status ID or field ID; procedures by project ID + issue type ID. Names are resolved when read. Evidence for deleted or inaccessible issues is marked, and the snapshot count is kept. An unknown status ID shows "workflow changed since vN", never drift.

## Alternatives rejected

Keying by names.

## Consequences

Slightly more lookups at read time.
