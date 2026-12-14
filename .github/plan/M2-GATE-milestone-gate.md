---
title: "M2-GATE · M2 gate: storyboard 1:00–2:55 runs for real on a clean dev site"
milestone: "M2 · Core Loop"
labels: ["gate"]
blocked_by: ["M2-01", "M2-02", "M2-03", "M2-04", "M2-05", "M2-06", "M2-07", "M2-08", "M2-09", "M2-10", "M2-11", "M2-12"]
estimate: "1h"
resources: ["DEV_SITE"]
needs: ["P-01", "P-02", "P-05", "P-07", "P-08", "P-11", "P-12", "P-13", "P-14", "P-15", "P-16", "P-22"]
---

## Context

M2 · Core Loop is done when the core loop works for real, exactly as the video will show it.
"Not working as shown in the video" is a disqualifier (PROJECT.md §1). PROJECT.md §8 sets the M2
gate: **storyboard scenes 1:00–2:55 run for real on a clean dev site**.

The gate proves those scenes from a clean state: a fresh `forge install` on the clean dev site,
migrations run by the lifecycle trigger
([ADR-0023](../../docs/adr/0023-migrations-on-lifecycle.md)), and the sample loaded through the UI.
Never a warm environment. It covers every milestone deliverable, so it scores under
**Technological Implementation** and **Presentation**.

The SOP paste in scene 1:00 belongs to M3 (M3-01, M3-02) and is proven by M3-GATE. Gates never defer
features: if any step below fails, fix it and re-run the whole gate.

## Scope

Run in this order, from the repository's `main` at the gate commit:

1. **Clean state**:
   - "Remove sample" if a sample exists, then `forge uninstall` Trodden from the dev site.
   - Confirm in Jira that no TROD* sample project and no Trodden fields remain.
   - Then `forge deploy -e development` and `forge install` (Jira only) on `$FORGE_DEV_SITE`.
2. **Migrations**: open the project page. "Setting up…" clears by itself, and `forge logs` shows
   `migrationRunner` completed from the installed trigger.
3. **Load the sample** (M2-04) from the admin page through the UI. It reaches `ready` with 50
   resolved refund cases plus the two demo items. Record the wall time.
4. **Find the procedure** (storyboard 1:00; M2-03, M2-06, M2-07):
   - As project admin, assign the owner (M2-08), then pick "Refund over policy limit" and click
     "Find the procedure".
   - The draft from 50 cases shows the spine, "Amount > 500 → Finance approval · 9 of 9",
     "Account type = Enterprise → Legal check · 7 of 7", the exceptions, and the LLM wording
     beside the status names (or the fallback note with a reason).
   - Durations are hidden.
5. **Evidence**: click "9 of 9". The popover lists 9 TROD items, each linking to an item whose
   Amount is > 500.
6. **Approve v1** (storyboard 1:50; M2-08):
   - Edit one step's wording, approve, and confirm the version history shows v1 with the approver
     and "from 50 cases".
   - **Stale check**: approve again from a second browser tab on the old base. It shows "A newer
     version was approved. Reload", and no v2 exists.
   - Record the time from "Find the procedure" to approved v1 (target < 5 min, PROJECT.md §2).
7. **The agent follows it** (storyboard 2:15; M2-09, M2-10):
   - In Rovo Chat, the Trodden agent on the $720 Enterprise refund item lists the v1 steps, names
     the Finance approvals team and the Legal check, and cites "v1, approved …".
   - `forge logs` shows `evt: agent_read, surface: action`.
8. **The audit line** (M2-12): the issue panel on that item shows "Approved procedure v1 · step x of
   y" and "Rovo agent read v1 at hh:mm" in the viewer's time zone. Load the panel 20 times and
   record the p95 of `panel.get` `ms` from `forge logs`.
9. **An MCP client gets it** (M2-11):
   - The owner has toggled "Expose tools" and authorised the client.
   - `get-approved-procedure` for the same item returns text identical to the action's v1 envelope,
     and `list-procedures` and `check-case` both work.
10. **skill.md**: download it from the procedure header. It shows v1 and the same steps.
11. **The guard** (storyboard 2:55): for the demo item of the work type with no procedure, both the
    Rovo agent and the MCP client answer "No approved procedure", with no steps listed. The issue
    panel does not appear on that item (display condition).
12. **Checks**:
    - CI is green on the gate commit, and `./scripts/landing-checks.sh` passes at full level
      (including `npm run eval`).
    - The M2-05 per-noise-level table and the M2-10 trajectory report pass on this commit's code. If
      the prompt, skill, action schema or model changed since M2-10's passing set, re-run the
      20-run trajectory eval.
13. **Evidence**: write `docs/evidence/m2-gate.md` with:
    - the timestamps of each step
    - the screenshots (saved in `docs/evidence/m2-gate/`)
    - the sample load time, the find-to-approve time and the p95s
    - the CI run URL and the commit SHA

## Out of scope

- The SOP comparison (M3-01, M3-02), drift and "Simulate new work" (M3)
- Teamwork Graph (M3-06)
- Production deploys

## Acceptance Criteria

- [ ] The fresh install follows a verified uninstall: no sample project or Trodden fields remain
      beforehand (screenshot), and migrations ran from the lifecycle trigger (log line)
- [ ] The sample was loaded through the admin UI to `ready`: 50 resolved cases and 2 demo items
- [ ] The draft shows "9 of 9" for Finance approval and "7 of 7" for Legal check, and the "9 of 9"
      popover lists exactly 9 items, each with Amount > 500
- [ ] v1 approved by the assigned owner; the stale second approval is refused with the reload
      message; the version history shows v1 only. Find-to-approve time is recorded (target < 5 min)
- [ ] The Rovo agent answer on the $720 item names Finance approval and the Legal check and cites
      v1; the `agent_read` log line is present
- [ ] The issue panel shows "v1 · step x of y" and the agent-read line. The `panel.get` p95 over 20
      loads is ≤ 2 s, and the action p95 (M2-10 report or this run) is ≤ 2 s
- [ ] The MCP client's `get-approved-procedure` output is identical to the action's envelope, and
      `list-procedures` and `check-case` both return results
- [ ] The downloaded `skill.md` shows v1 with the same steps
- [ ] The no-procedure work type gets "No approved procedure" from the agent and from MCP, and shows
      no issue panel
- [ ] CI is green on the gate commit. `./scripts/landing-checks.sh` (full) passes. `npm run eval`
      meets every M2-05 threshold. A passing M2-10 trajectory set is valid for this code
- [ ] `docs/evidence/m2-gate.md` is complete, with screenshots

## Deliverables

- `docs/evidence/m2-gate.md`
- `docs/evidence/m2-gate/*.png`
- the handoff comment

## Validation Gate

```bash
set -euo pipefail
python3 scripts/check-prereqs.py
: "${FORGE_DEV_SITE:?export FORGE_DEV_SITE (value never printed)}"
npm ci
./scripts/landing-checks.sh
npm run build:ui   # static/ui/build is gitignored: forge deploy and the manifest resource check need it
npm run eval
node scripts/validate-manifest.mjs
python3 scripts/check-plan.py
# clean state: remove the sample in the UI first, then:
forge uninstall -e development --site "$FORGE_DEV_SITE" --product jira --non-interactive || true
forge deploy -e development --non-interactive
forge install -e development --site "$FORGE_DEV_SITE" --product jira --non-interactive
# ... run Scope steps 2–11 through the UI, Rovo Chat and the MCP client ...
forge logs -e development --since 2h -n 2000 > "$TMPDIR/m2-gate-logs.txt"   # without -n the CLI returns only 20 lines (BL-01)
grep -q 'migrationRunner' "$TMPDIR/m2-gate-logs.txt"
grep -q '"evt":"agent_read"' "$TMPDIR/m2-gate-logs.txt"
grep '"surface":"mcp"' "$TMPDIR/m2-gate-logs.txt" | head -1
node evals/trajectory/score.mjs docs/evidence/trajectory
gh run list --branch main --limit 1 --json conclusion -q '.[0].conclusion' | grep -qx success
test -s docs/evidence/m2-gate.md
ls docs/evidence/m2-gate/*.png | wc -l | awk '{ if ($1 < 8) { print "need a screenshot per scene"; exit 1 } }'
```

## Handoff → M3 (all), M4-01, M4-03

Comment with:
- the gate commit SHA and the CI run URL
- the sample key, the expected numbers (9 of 9, 7 of 7, 50 cases)
- the find-to-approve time and the p95s
- the owner steps that were needed (Expose tools, MCP OAuth)
- any flaky step

M4-01 copies the numbers and owner steps into JUDGES.md. M4-03 may record scenes 1:00–2:55 against
this build.
