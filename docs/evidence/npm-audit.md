# npm audit: production dependency tree

> Recorded by M1-05 on 2026-12-12 (BL-01 7652132436). Re-run when any `@forge/*` package is bumped, and before submission.

```bash
npm audit --omit=dev        # 12 vulnerabilities: 7 moderate, 5 high, 0 critical
```

None of the findings is in code Trodden ships or calls at runtime. All 12 are transitive through two Atlassian packages pinned by PROJECT.md §4: `@forge/bridge` 7.5.0 (the Custom UI bridge) and `@forge/manifest` 13.10.0 (the manifest schema, which `@forge/bridge` depends on). npm's suggested fixes are **downgrades**, to `@forge/bridge` 5.8.0 and `@forge/manifest` 10.0.0, which would break the §4 versions, so they are not taken.

## Findings and reachability

| Package | Severity | Advisory | Path | Reachable in Trodden? |
|---|---|---|---|---|
| `prosemirror-view` < 1.42.3 | high | GHSA-c8x8-7fp4-3x9w (paste-handling XSS) | `@forge/bridge` → `@atlaskit/adf-schema` → `@atlaskit/editor-prosemirror` → `prosemirror-view` | **No.** The Custom UI renders no ProseMirror editor and accepts no paste into one. A production build with `invoke`, `view` and `router` imported from `@forge/bridge` contains no `prosemirror`, `adf-schema` or `editor-prosemirror` code (grep of `static/ui/build/assets/*.js`: 0 matches). |
| `@atlaskit/editor-prosemirror`, `@atlaskit/adf-schema`, `@atlaskit/adf-schema-generator`, `@forge/bridge` | high | inherited from `prosemirror-view` | as above | **No**, same evidence |
| `css-what` < 8.1.0 | moderate | GHSA-4x64-245j-54h4 (selector re-emission), nested-selector DoS | `@forge/manifest` → `cheerio` → `cheerio-select` / `css-select` → `css-what` | **No.** `@forge/manifest` runs only at build time (`scripts/validate-manifest.mjs`, the Forge CLI). It is not imported by `src/` or `static/ui/src`, and is absent from the UI bundle (0 matches). |
| `cheerio`, `cheerio-select`, `css-select`, `@forge/manifest` | moderate | inherited from `css-what` | as above | **No**, build time only |
| `glob` 13.0.5–14.0.5 | moderate | GHSA-qxr8-q827-836c (`ignore` brace expansion), absolute `ignore` bypass | `@forge/manifest` → `glob` | **No**, build time only; Trodden passes no untrusted patterns |
| `minimatch` 7.0.0–11.0.0 | moderate | GHSA-g3hv-75wg-m249 (globparts DoS), `escape()` mismatch | `@forge/manifest` → `minimatch` | **No**, build time only |

The backend bundle (`src/`) imports `@forge/api`, `@forge/resolver` and `@forge/sql` only, with `@forge/kvs`, `@forge/events`, `@forge/llm` and `@forge/teamwork-graph` to come. None of the packages above is in its import graph (`grep -rn "@forge/manifest\|glob\|minimatch" src`: no matches).

## Recheck
- When `@forge/bridge` or `@forge/manifest` releases a version whose tree clears these advisories, bump it, if PROJECT.md §4 allows, and re-run this audit.
- Before submission (M4), re-run `npm audit --omit=dev` and the bundle grep above, and update this page.
