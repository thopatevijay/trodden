---
title: "M0-07 · Repo bootstrap: npm workspaces, TypeScript 5.9.3, lint, vitest, manifest validation, gitleaks, MIT, CI with cache; feedback-loop budgets measured"
milestone: "M0 · Recon & Bootstrap"
labels: ["infra"]
blocked_by: []
estimate: "4h"
resources: []
needs: ["P-01", "P-03", "P-04", "P-07"]
---

## Context

Every later ticket lands through `./scripts/landing-checks.sh`, which already calls
`npm run typecheck`, `npm run lint`, `npm run test` and `node scripts/validate-manifest.mjs` but finds
no `package.json` yet. This ticket creates the skeleton those checks run against, and CI that runs
the same chain on every PR ([ADR-0016](../../docs/adr/0016-ci-and-deploy.md)). Layout and import
rules come from [ADR-0001](../../docs/adr/0001-forge-modular-monolith.md); the licence from
[ADR-0019](../../docs/adr/0019-licence.md). Feedback-loop budgets are requirements
(`docs/architecture.md` §1: unit tests ≤ 1 min, PR CI ≤ 5 min, deploy + reinstall ≤ 3 min, sample
reset ≤ 2 min), and a slow loop is paid on every ticket, so they are measured now.

Pin TypeScript **5.9.3**, not 7.x: the Forge bundler ships TS 5.9.2 + ts-loader
(`docs/research/notes/kickoff-b3-forge.md` §1).

## Scope

**Root** (`package.json`, `"private": true`, `"workspaces": ["static/ui"]`, `"engines": {"node": "^24.22.1"}`, `"type": "module"` only if the Forge bundler accepts it, else CommonJS):

- dependencies at the exact versions in `PROJECT.md` §4 (recheck on npm on the day; exact pins, no `^`):
  `@forge/api`, `@forge/resolver`, `@forge/sql`, `@forge/kvs`, `@forge/events`, `@forge/llm`,
  `@forge/teamwork-graph`
- devDependencies: `typescript@5.9.3`, `vitest@5.1.2`, `@forge/manifest@13.10.0`, `eslint` and
  `typescript-eslint` (pin the versions verified on npm on the day)
- scripts: `typecheck` (`tsc --noEmit -p .` then `npm run typecheck -w static/ui`), `lint`
  (`eslint .`), `test` (`vitest run`), `build:ui` (`npm run build -w static/ui`)
- `tsconfig.json`: `strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`, target ES2023,
  `moduleResolution` matching the Forge bundler; `src/**`, `scripts/**/*.ts` included
- `eslint.config.js` (flat config): typescript-eslint recommended-type-checked; **`no-restricted-imports`
  in `src/domain/**`** forbidding `@forge/*`, `node:fs`, `node:http(s)`, `node:net`, `fs` (ADR-0001,
  the same rule landing-checks greps); `@typescript-eslint/ban-ts-comment` on
- `vitest.config.ts`: `src/**/*.test.ts`, a 60 s whole-suite budget noted in a comment
- `src/domain/index.ts` + `src/domain/index.test.ts` (one trivial pure function and test, so the
  chain is proven), `src/adapters/.gitkeep`, `src/handlers/index.ts` (one resolver stub exported as
  `handler`)
- `manifest.yml` skeleton: `app.id` placeholder (`ari:cloud:ecosystem::app/00000000-0000-0000-0000-000000000000`,
  replaced by M0-08's `forge register`), `runtime: nodejs24.x`, one `function` (resolver), one
  `jira:projectPage` with `resource: main` and `render: native`, `resources: [{key: main, path: static/ui/build}]`,
  **`sql` and `llm` modules included from the first deploy** (adding either later forces a major
  upgrade every admin must approve), scopes `read:jira-work`, `storage:app`; no Confluence, no `licensing`
- `scripts/validate-manifest.mjs`: loads `@forge/manifest`'s `validate()` from the root
  `node_modules` (the same package the Forge CLI bundles); prints each error with its path and exits 1
  on any; when a global `forge` CLI is present, warns if its bundled `@forge/manifest` version differs
  from the pinned one
- `LICENSE` is already MIT: confirm the holder and year; add `"license": "MIT"` to both package files
- `.nvmrc` = `24.22.1`

**`static/ui`** workspace: React 18 + Vite + Atlaskit (`react`, `react-dom`, `vite`,
`@vitejs/plugin-react`, `@atlaskit/tokens`, `@atlaskit/css-reset`; pin the versions verified on npm on
the day, React **18**, matching `@forge/react`'s peer), `@forge/bridge` at the §4 version;
`vite.config.ts` with `base: './'` and `outDir: build`; `tsconfig.json` strict; `src/main.tsx`
rendering one placeholder component that reads a string from `src/i18n/en.json` (create the catalogue
with one key); scripts `build`, `typecheck`, `lint`.

**Secret scanning**: `.gitleaks.toml` extending the default rules, allowlisting `fixtures/**`
placeholders only (`example.atlassian.net`, `acc-NN`); a `secrets` npm script running
`gitleaks detect --no-banner --redact`.

**CI** `.github/workflows/ci.yml` on `pull_request` and `push` to `main`: `actions/setup-node` with
`node-version-file: .nvmrc` and `cache: npm` (keyed on `package-lock.json`), `npm ci`, gitleaks
8.30.1 downloaded from its GitHub release and checked against the release checksum (no
`gitleaks-action`, which needs a licence for org accounts), `./scripts/landing-checks.sh` (full
level), `npm run build:ui`. `concurrency` cancels superseded runs. Pinned action SHAs.

**Measure the loops** and write `docs/evidence/feedback-loops.md`:

| Loop | Budget | Measure here | Measured by |
|---|---|---|---|
| Unit tests | ≤ 1 min | `time npm test` | this ticket |
| Local landing checks (`--fast`, full) | ≤ 2 min | `time ./scripts/landing-checks.sh` | this ticket |
| PR CI, cold cache and warm cache | ≤ 5 min | two CI runs' durations from `gh run view --json` | this ticket |
| Deploy + reinstall | ≤ 3 min | — | M0-08 adds its row |
| Sample reset | ≤ 2 min | — | M2-04 adds its row |

## Out of scope

- `forge register`, environments and the deploy workflow (M0-08)
- axe in CI (M3-09); evals job (M2-05)
- Any product logic, schema or UI beyond the placeholder

## Acceptance Criteria

- [ ] `npm ci` from a clean clone succeeds; `package-lock.json` committed; all versions exact
- [ ] `npm run typecheck`, `npm run lint`, `npm test`, `npm run build:ui` pass locally
- [ ] `node scripts/validate-manifest.mjs` passes on the skeleton manifest and **fails** (exit 1, error
      printed) on a copy with an unknown property (proved in the gate below)
- [ ] An `import '@forge/api'` added to a file in `src/domain` fails `npm run lint` (proved below, then reverted)
- [ ] `gitleaks detect` passes on the repo and catches a planted fake key in a temp copy
- [ ] `./scripts/landing-checks.sh` (full) passes
- [ ] CI is green on the PR; the second run shows a cache hit in the `setup-node` step log
- [ ] `docs/evidence/feedback-loops.md` holds the measured numbers for the four rows this ticket owns,
      each within budget or with a BL-01 entry naming the fix
- [ ] `manifest.yml` contains `sql` and `llm` modules and no `confluence` or `licensing`

## Deliverables

- `package.json`, `package-lock.json`, `tsconfig.json`, `eslint.config.js`, `vitest.config.ts`, `.nvmrc`, `.gitleaks.toml`
- `src/domain/index.ts`, `src/domain/index.test.ts`, `src/adapters/.gitkeep`, `src/handlers/index.ts`
- `manifest.yml` (skeleton), `scripts/validate-manifest.mjs`
- `static/ui/` (`package.json`, `vite.config.ts`, `tsconfig.json`, `index.html`, `src/main.tsx`, `src/i18n/en.json`)
- `.github/workflows/ci.yml`
- `docs/evidence/feedback-loops.md`

## Validation Gate

```bash
set -euo pipefail
npm ci
time npm test
npm run typecheck
npm run lint
npm run build:ui
node scripts/validate-manifest.mjs
# the validator rejects a bad manifest
tmp=$(mktemp -d "$TMPDIR/m007.XXXX"); cp manifest.yml "$tmp/manifest.yml"
printf 'notAModule: true\n' >> "$tmp/manifest.yml"
if (cd "$tmp" && node "$OLDPWD/scripts/validate-manifest.mjs"); then echo "validator accepted a bad manifest"; exit 1; fi
# the domain import rule bites
echo "import '@forge/api';" > src/domain/__probe.ts
if npx eslint src/domain/__probe.ts; then rm src/domain/__probe.ts; echo "domain rule missing"; exit 1; fi
rm src/domain/__probe.ts
grep -qE '^\s*sql:' manifest.yml && grep -qE '^\s*llm:' manifest.yml
if grep -nE 'confluence|^\s*licensing:' manifest.yml; then echo "forbidden match above"; exit 1; fi
grep -q '"typescript": "5.9.3"' package.json
gitleaks detect --no-banner --redact
time ./scripts/landing-checks.sh
gh run list --workflow ci.yml --limit 2 --json conclusion,databaseId | jq -e 'all(.conclusion == "success")'
grep -E 'Unit tests|PR CI' docs/evidence/feedback-loops.md
```

(`validate-manifest.mjs` takes the manifest path as an optional first argument if running from a
temp directory proves awkward; adjust the probe accordingly.)

## Handoff

- **M0-08** needs the manifest skeleton (to `forge register` into), the CI workflow (to add the deploy
  workflow beside it), and the feedback-loops file (to add the deploy + reinstall row).
- **M1-02** and every backend ticket need the `src/domain` lint rule and vitest config.
- **M0-09 / M1-03** need `static/ui` and the `en.json` catalogue location.
- **M2-05** adds the `eval` npm script that landing-checks already looks for.
- **M3-09** adds axe to CI.
- Comment on this issue: the measured loop numbers and the exact pinned versions of eslint,
  typescript-eslint, React, Vite and Atlaskit packages.
