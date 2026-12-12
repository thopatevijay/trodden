---
title: "BL-01 · Backlog"
milestone: "M4 · Submission"
labels: ["meta"]
blocked_by: []
estimate: "0h"
resources: []
needs: []
---

## Context

During a short build, every discovered problem is a fork in the road: fix it now and lose the
ticket in flight, or forget it and lose the finding. This issue is the third option. Findings are
logged here as comments with `/backlog` (see `.claude/commands/backlog.md`), never as edits to this
body.

The backlog shrinks continuously:

- every ticket runs a best-effort **backlog pass** before merging (`/start` Phase 7b)
- every passed milestone gate spawns a **post-gate sweep** (`/gate` step 8)
- what remains at submission is triaged by `M4-08` into two scored assets: the *"What this system
  does not do"* slide and the *Future Roadmap* dimension. A limitation found and stated is a
  strength; the same limitation found by a judge is a hole.

This issue stays open until submission. Entries are **never deleted**; only their `**Status:**`
line changes, in place.

## Entry format

One comment per finding:

```markdown
### <YYYY-MM-DD HH:MM> · found in <TICKET-ID> · <type>
**What:**        <one line>
**Impact:**      <what breaks or is at risk>
**Workaround:**  <what we did instead, or "none — deferred">
**Action:**      <fix now | fix before submission | accept as limitation | document in HLD>
**Owner ticket:** <ticket id whose scope it belongs to, or "this ticket">
**Status:** open
```

- `<type>` is exactly one of: `bug` · `gap` · `pitfall` · `constraint` · `assumption-wrong` ·
  `perf` · `security` · `data-quality`
- `**Owner ticket:**` names the ticket whose scope the fix belongs to. The backlog pass and the
  post-gate sweep select entries by it (entries owned by the current ticket, by a ticket of the
  gated milestone, or deferred to a ticket that is now closed)
- `**Status:**` is updated **in place** by the backlog pass and the sweep
  (`gh api -X PATCH repos/$REPO/issues/comments/<id>`), to one of:
  - `open`
  - `fixed in #<pr>` (a sweep adds `(sweep <MS>)`)
  - `deferred → <ticket> (<blocker>)`
  - `accepted limitation (<reason>)`

## Triage rule (applied when logging)

- Blocks the current ticket's AC → fix it now, and still log it
- Breaks a later ticket → log it here **and** post a `blocker` comment on that ticket
- Neither → log and defer; do not touch it

If a finding invalidates something in `PROJECT.md`, correct `PROJECT.md` in the same commit as the
current ticket's work. Vague notes ("perf could be better") are not findings: investigate or drop.
