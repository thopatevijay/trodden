# Tokens

Trodden uses **Atlaskit design tokens** from `@atlaskit/tokens`, read with `token('…')` in code, so
the UI follows Jira's light or dark theme (Custom UI turns this on with `view.theme.enable()` from
`@forge/bridge`). No hex value appears in component code. The hex values below exist only to audit
contrast.

## 1. Where the hex values come from

- **Source:** `@atlaskit/tokens` **20.15.0**, fetched from npm on 2026-12-12 into a scratch folder
  (not installed in the repo). Light values from `dist/cjs/artifacts/themes/atlassian-light.js`, dark
  values from `dist/cjs/artifacts/themes/atlassian-dark.js` (the `--ds-*` custom properties). Spacing
  from `atlassian-spacing.js`, typography from `atlassian-typography.js`, radius and border width
  from `atlassian-shape.js`. Breakpoints from `@atlaskit/primitives` 23.0.0
  `dist/cjs/responsive/constants.js`.
- **Ratios:** computed with the WCAG 2.2 relative-luminance formula in Python, from those hex values.
  Alpha tokens (`color.background.neutral`, `color.border`) were composited over the surface first;
  the composite is written next to them.
- **Assumption the builder must verify in M3-09:** Atlaskit versions are pinned in M0-07, and Jira
  may serve a different theme variant to the iframe (for example the `-increased-contrast` themes or
  a future palette refresh). M3-09 re-reads the resolved values at the pinned version, in the running
  app, in both themes, and re-runs this table. Any pair that drops below its threshold is a blocker.
- **Assumption:** the icon names in §4 exist in `@atlaskit/icon` 38.3.1 under `core/` (checked in the
  same fetched tarball on 2026-12-12). Re-check at the pinned version.

## 2. Colour roles

| Role | Atlaskit token | Light hex | Dark hex | Notes |
|---|---|---|---|---|
| Page background | `elevation.surface` | #FFFFFF | #1F1F21 | |
| Sunken area (gaps panel, run log) | `elevation.surface.sunken` | #F8F8F8 | #18191A | |
| Raised (popover trigger rows on hover only) | `elevation.surface.raised` | #FFFFFF | #242528 | |
| Overlay (popovers, dialogs) | `elevation.surface.overlay` | #FFFFFF | #2B2C2F | |
| Body text | `color.text` | #292A2E | #CECFD2 | 14.3:1 light, 10.6:1 dark on surface; 9.0:1 dark on overlay |
| Secondary text | `color.text.subtle` | #505258 | #A9ABAF | 7.8:1 light, 7.2:1 dark on surface; 7.4:1 light on sunken; 6.1:1 dark on overlay |
| Meta text (case keys, timestamps) | `color.text.subtlest` | #6B6E76 | #96999E | 5.1:1 light, 5.8:1 dark on surface; 4.8:1 light on sunken; 4.9:1 dark on overlay. **Never** on `color.background.neutral` (4.5:1, too close) |
| Links | `color.link` | #1868DB | #669DF1 | 5.2:1 light, 6.0:1 dark on surface; 4.9:1 light on sunken; 5.1:1 dark on overlay |
| Primary button | `color.background.brand.bold` + `color.text.inverse` | #1868DB / #FFFFFF | #669DF1 / #1F1F21 | 5.2:1 light, 6.0:1 dark |
| Dividers | `color.border` | #0B120E24 (#DDDEDD on white) | #E3E4F21F (#37373A on surface) | decorative only, never the sole boundary of a control |
| Control and path borders | `color.border.bold` | #7D818A | #7E8188 | 3.9:1 light, 4.2:1 dark (non-text, needs 3:1) |
| Focus ring | `color.border.focused`, 2 px (`border.width.focused`) | #4688EC | #8FB8F6 | 3.5:1 light, 8.1:1 dark against surface |
| Selected row | `color.background.selected` | #E9F2FE | #1C2B42 | always paired with a 2 px `color.border.selected` left edge |

## 3. Status families

Each status uses one family: text token, icon token, and a badge background token. Ratios below are
for every pair a status can render in: on the page surface, on its own badge background, and inside
an overlay (popover or dialog). Text must be at least **4.5:1**, icons at least **3:1**.

**Light theme**

| Family | Text token (hex) | Icon token (hex) | Badge background (hex) | Text on surface | Text on badge | Text on overlay | Icon on surface | Icon on badge | Icon on overlay |
|---|---|---|---|---|---|---|---|---|---|
| success | `color.text.success` #4C6B1F | `color.icon.success` #6A9A23 | `color.background.success` #EFFFD6 | 6.1:1 | 5.8:1 | 6.1:1 | 3.4:1 | 3.2:1 | 3.4:1 |
| information | `color.text.information` #1558BC | `color.icon.information` #357DE8 | `color.background.information` #E9F2FE | 6.7:1 | 5.9:1 | 6.7:1 | 4.0:1 | 3.5:1 | 4.0:1 |
| warning | `color.text.warning` #9E4C00 | `color.icon.warning` #E06C00 | `color.background.warning` #FFF5DB | 6.0:1 | 5.5:1 | 6.0:1 | 3.3:1 | 3.1:1 | 3.3:1 |
| discovery | `color.text.discovery` #803FA5 | `color.icon.discovery` #AF59E1 | `color.background.discovery` #F8EEFE | 6.6:1 | 5.9:1 | 6.6:1 | 3.9:1 | 3.5:1 | 3.9:1 |
| danger | `color.text.danger` #AE2E24 | `color.icon.danger` #C9372C | `color.background.danger` #FFECEB | 6.5:1 | 5.7:1 | 6.5:1 | 5.2:1 | 4.5:1 | 5.2:1 |
| neutral | `color.text.subtle` #505258 | `color.icon.subtle` #505258 | `color.background.neutral` #0515240F (#F0F1F2 over surface) | 7.8:1 | 6.9:1 | 7.8:1 | 7.8:1 | 6.9:1 | 7.8:1 |

**Dark theme**

| Family | Text token (hex) | Icon token (hex) | Badge background (hex) | Text on surface | Text on badge | Text on overlay | Icon on surface | Icon on badge | Icon on overlay |
|---|---|---|---|---|---|---|---|---|---|
| success | `color.text.success` #B3DF72 | `color.icon.success` #82B536 | `color.background.success` #28311B | 10.7:1 | 8.9:1 | 9.1:1 | 6.7:1 | 5.6:1 | 5.7:1 |
| information | `color.text.information` #8FB8F6 | `color.icon.information` #4688EC | `color.background.information` #1C2B42 | 8.1:1 | 7.0:1 | 6.9:1 | 4.7:1 | 4.1:1 | 4.0:1 |
| warning | `color.text.warning` #FBC828 | `color.icon.warning` #FBC828 | `color.background.warning` #3A2C1F | 10.5:1 | 8.6:1 | 8.9:1 | 10.5:1 | 8.6:1 | 8.9:1 |
| discovery | `color.text.discovery` #D8A0F7 | `color.icon.discovery` #BF63F3 | `color.background.discovery` #35243F | 8.1:1 | 7.0:1 | 6.8:1 | 4.9:1 | 4.3:1 | 4.2:1 |
| danger | `color.text.danger` #FD9891 | `color.icon.danger` #F15B50 | `color.background.danger` #42221F | 7.9:1 | 6.8:1 | 6.7:1 | 5.0:1 | 4.3:1 | 4.2:1 |
| neutral | `color.text.subtle` #A9ABAF | `color.icon.subtle` #A9ABAF | `color.background.neutral` #CECED912 (#2B2B2E over surface) | 7.2:1 | 6.1:1 | 6.1:1 | 7.2:1 | 6.1:1 | 6.1:1 |

Narrowest margins: light warning icon on its badge (3.06:1, passes 3:1) and light success icon on its
badge (3.19:1). M3-09 re-checks these two first.

## 4. Status semantics

Every status is **icon + label + colour**. The label is always visible text (never a tooltip only)
and the icon is decorative to screen readers (`label=""`) because the text already says it. The
`StatusBadge` component (`components.md`) renders these.

| Status | Icon (`@atlaskit/icon/core/…`) | Label (key → English) | Family | Light: text / icon on surface | Dark: text / icon on surface | Where |
|---|---|---|---|---|---|---|
| **Approved** | `check-circle` | `status.approved` → Approved v{version} | success | 6.1:1 / 3.4:1 | 10.7:1 / 6.7:1 | home, draft header, history, issue panel |
| **Draft** | `edit` | `status.draft` → Draft | information | 6.7:1 / 4.0:1 | 8.1:1 / 4.7:1 | home, draft header |
| **Drift open** | `warning` | `status.driftOpen` → Drift: {count, plural, one {# open alert} other {# open alerts}} | warning | 6.0:1 / 3.3:1 | 10.5:1 / 10.5:1 | home drift badge, drift, issue panel |
| **Workflow changed** | `data-flow` | `status.workflowChanged` → Workflow changed since v{version} | neutral | 7.8:1 / 7.8:1 | 7.2:1 / 7.2:1 | home, drift, issue panel |
| **Not enough signal** | `chart-bar` | `status.notEnoughSignal` → Not enough signal | neutral | 7.8:1 / 7.8:1 | 7.2:1 / 7.2:1 | home, draft |
| **Label: suggested by LLM** | `ai-generative-text-summary` | `labelSource.llm` → Suggested by LLM | discovery | 6.6:1 / 3.9:1 | 8.1:1 / 4.9:1 | draft step rows, SOP matches |
| **Label: deterministic** | `database` | `labelSource.deterministic` → Jira name | neutral | 7.8:1 / 7.8:1 | 7.2:1 / 7.2:1 | draft step rows |
| **Not connected** | `link-broken` | `status.notConnected` → Not connected | neutral | 7.8:1 / 7.8:1 | 7.2:1 / 7.2:1 | admin Teamwork Graph, history version row |

Supporting statuses (same rules):

| Status | Icon | Label (key → English) | Family | Light text / icon | Dark text / icon |
|---|---|---|---|---|---|
| Run in progress | `refresh` | `status.running` → Finding the procedure | information | 6.7:1 / 4.0:1 | 8.1:1 / 4.7:1 |
| Run failed | `error` | `status.runFailed` → Run failed | danger | 6.5:1 / 5.2:1 | 7.9:1 / 5.0:1 |
| No approved procedure | `cross-circle` | `status.noApproved` → No approved procedure | neutral | 7.8:1 / 7.8:1 | 7.2:1 / 7.2:1 |
| Alert resolved | `check-circle` | `status.alertResolved` → Resolved | neutral | 7.8:1 / 7.8:1 | 7.2:1 / 7.2:1 |
| Marked as exception | `flag` | `status.exception` → Exception | neutral | 7.8:1 / 7.8:1 | 7.2:1 / 7.2:1 |
| Connected / published | `link` | `status.connected` → Connected | success | 6.1:1 / 3.4:1 | 10.7:1 / 6.7:1 |
| Kill switch on | `power-plug` | `status.killSwitchOn` → Paused by admin | danger | 6.5:1 / 5.2:1 | 7.9:1 / 5.0:1 |
| Sample data | `clipboard` | `common.sampleData` → Sample data | neutral | 7.8:1 / 7.8:1 | 7.2:1 / 7.2:1 |

**Colour-blind safety.** The palette is not relied on to separate statuses. Under deuteranopia and
protanopia, success green, warning orange and danger red converge, so each carries a distinct icon
silhouette (circle with tick, triangle, circle with bar) and a word. Neutral statuses share one
colour on purpose: they need no action, and their icon and label tell them apart. Never place two
statuses side by side that differ only in colour. The LLM chip (purple, `ai-generative-text-summary`)
and the deterministic chip (grey, `database`) differ in icon, word and colour.

## 5. Spacing, typography, elevation, shape

| Use | Atlaskit token | Value |
|---|---|---|
| Inline gap inside a badge or chip | `space.050` | 4 px |
| Gap between icon and label | `space.075` | 6 px |
| Gap between rows in a list | `space.100` | 8 px |
| Step row vertical padding | `space.150` | 12 px |
| Side padding at 375 | `space.200` | 16 px |
| Side padding at 768; section gap | `space.300` | 24 px |
| Side padding at 1440; column gutter | `space.400` | 32 px |
| Gap between page sections at 1440 | `space.500` | 40 px |
| Page title | `font.heading.large` | Atlassian Sans 653, 24/28 |
| Section heading | `font.heading.small` | 653, 16/20 |
| Step label | `font.heading.xsmall` | 653, 14/20 |
| Body | `font.body` | 400, 14/20 |
| Meta, chips | `font.body.small` | 400, 12/16 |
| Lead sentence on home | `font.body.large` | 400, 16/24 |
| Evidence count in popover header | `font.metric.small` | 653, 16/20, tabular figures |
| Code (`skill.md` path) | `font.code` | Atlassian Mono |
| Popovers, dialogs | `elevation.shadow.overlay` + `elevation.surface.overlay` | |
| Raised (sticky approve bar) | `elevation.shadow.raised` + `elevation.surface.raised` | |
| Badges, chips | `radius.small` | 4 px |
| Buttons, inputs | Atlaskit default | |
| Dialogs, popovers | `radius.large` | 8 px |
| Borders | `border.width` | 1 px |
| Focus ring, selected edge | `border.width.focused`, `border.width.selected` | 2 px |

Breakpoints (`@atlaskit/primitives`): `xxs` 0, `xs` 30rem (480), `sm` 48rem (768), `md` 64rem
(1024), `lg` 90rem (1440), `xl` 110.5rem (1768). Specs design at 375 (`xxs`), 768 (`sm`) and 1440
(`lg`).

## 6. Custom tokens (each with a reason)

Atlaskit has no token for these. They live in `static/ui/src/design/tokens.ts` as constants that
reference Atlaskit tokens where they hold colour.

| Custom token | Value | Reason |
|---|---|---|
| `trodden.path.stroke.min` | 2 px | The evidence path encodes support as line weight. Atlaskit has no data-encoding stroke token. 2 px keeps the thinnest line visible. |
| `trodden.path.stroke.max` | 8 px | Upper end of the weight scale. Weight = min + (max - min) x n / N, rounded to whole pixels. |
| `trodden.path.color` | `color.border.bold` | The path is evidence, not status, so it stays neutral. 3.9:1 light, 4.2:1 dark (graphics need 3:1). Outlier side tracks use the same colour, dashed 4/4. |
| `trodden.measure` | 72ch | Prose line length cap (draft intro, SOP text, dialog body). Atlaskit has no measure token. |
| `trodden.target.mobile` | 44 px | The project's mobile target size (above WCAG 2.5.8's 24 px). Atlaskit buttons are 32 px; at `xxs` every interactive element gets a 44 px min height and hit area. |
| `trodden.path.draw` | 400 ms, `ease-out` | The one motion moment (path draws once when a run completes). Zero under `prefers-reduced-motion: reduce`. |

## 7. Do and don't

- Do read every colour through `token()`. Don't use Atlaskit's legacy `colors` palette or hex.
- Do put status text in the status family's text token. Don't put status text in the icon token
  (icon tokens are below 4.5:1 in light).
- Do use `color.text.subtlest` only on `elevation.surface`, `surface.sunken` or `surface.overlay`.
- Don't introduce new hues. If a new status appears, map it to one of the six families and give it
  its own icon and label.
