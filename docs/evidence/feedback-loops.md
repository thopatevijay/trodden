# Feedback-loop budgets: measured

Budgets come from `docs/architecture.md` §1. A loop over budget gets a BL-01 entry naming the fix.
Local numbers were measured on an Apple M4 (10 cores) with Node 24.22.1 and npm 11.19.1. CI numbers were
measured on GitHub-hosted `ubuntu-latest`. Wall time is the run's `createdAt` → `updatedAt` from
`gh run view --json`; job time is the `checks` job's `startedAt` → `completedAt`.

| Loop | Budget | Measured | Within budget | Measured by |
|---|---|---|---|---|
| Unit tests (`time npm test`) | ≤ 1 min | 0.26 s real (3 runs; vitest reports 63–77 ms for 1 file, 2 tests) | yes | M0-07 |
| Local landing checks, `--fast` | ≤ 2 min | 8.2 s real | yes | M0-07 |
| Local landing checks, full | ≤ 2 min | 9.9 s cold, 7.8 s warm (`/usr/bin/time -p`) | yes | M0-07 |
| PR CI, cold cache | ≤ 5 min | 40 s wall, 35 s job (run 48977910547; setup-node: no cache, then "Cache saved") | yes | M0-07 |
| PR CI, warm cache | ≤ 5 min | 33 s wall, 31 s job (run 48978032930; setup-node log: "Cache hit for: node-cache-Linux-x64-npm-71da6626…", "Cache restored successfully") | yes | M0-07 |
| Deploy + reinstall | ≤ 3 min | Actions `development` job (npm ci, Forge CLI, UI build, `forge deploy`, `forge install --upgrade`): 74 s, 60 s, 62 s (run 48982757462, attempts 1–3). Inside it, `forge deploy` took 30 / 30 / 29 s; `install --upgrade` took 7 s for the major upgrade (attempt 1), 2 s when already current. Local: `forge deploy` 32 s; first `forge install` on the dev site 71 s; major `install --upgrade` 15 s | yes | M0-08 |
| Sample reset | ≤ 2 min | — | — | M2-04 adds its row |

These are baseline numbers for the skeleton: one test file, and a UI that is a single placeholder.
Re-measure at each milestone gate. If a loop crosses its budget, log it on BL-01 and do not raise the budget.
