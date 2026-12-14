#!/usr/bin/env node
// Token contrast check (M3-09; docs/design/tokens.md §1-§3). jsdom can't compute contrast, so this
// reads the resolved hex of every text/background pair the design uses from the pinned
// @atlaskit/tokens themes (light and dark) and checks WCAG 2.2: text >= 4.5:1 (1.4.3), UI components
// and icons >= 3:1 (1.4.11). Alpha tokens are composited over the surface they sit on first.
//
//   node scripts/check-contrast.mjs
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const THEMES = ['light', 'dark'];
const TEXT = 4.5;
const UI = 3;

/** `color.text.subtle` → `--ds-text-subtle`; `elevation.surface.overlay` → `--ds-surface-overlay`. */
const cssVar = (token) => `--ds-${token.replace(/^(color|elevation)\./, '').split('.').join('-')}`;

function themeValues(theme) {
  const css = require(`@atlaskit/tokens/dist/cjs/artifacts/themes/atlassian-${theme}.js`).default;
  return new Map([...css.matchAll(/(--ds-[a-z0-9-]+):\s*(#[0-9A-Fa-f]{6,8})\s*;/g)].map((m) => [m[1], m[2]]));
}

const SURFACES = ['elevation.surface', 'elevation.surface.sunken', 'elevation.surface.overlay'];
const FAMILIES = ['success', 'information', 'warning', 'discovery', 'danger'];

/** Every pair from tokens.md: [foreground, background, threshold, where]. */
const PAIRS = [
  // §2 colour roles: body, secondary and meta text and links, on every surface they render on.
  ...['color.text', 'color.text.subtle', 'color.text.subtlest', 'color.link'].flatMap((fg) => SURFACES.map((bg) => [fg, bg, TEXT, 'text'])),
  ['color.text.inverse', 'color.background.brand.bold', TEXT, 'primary button'],
  ['color.text.selected', 'color.background.selected', TEXT, 'selected row and tab'],
  ['color.text', 'color.background.input', TEXT, 'text field'],
  ['color.text.subtle', 'color.background.neutral', TEXT, 'neutral badge'],
  ['color.icon.subtle', 'color.background.neutral', UI, 'neutral badge icon'],
  // Non-text: control borders, the path, the focus ring, progress fills.
  ...['elevation.surface', 'elevation.surface.overlay'].flatMap((bg) => [
    ['color.border.bold', bg, UI, 'control and path border'],
    ['color.border.input', bg, UI, 'text field border'],
    ['color.border.focused', bg, UI, 'focus ring'],
    ['color.border.selected', bg, UI, 'selected edge'],
    ['color.background.information.bold', bg, UI, 'progress fill'],
  ]),
  // §3 status families: text and icon on the surface, the overlay and the family's own badge.
  ...FAMILIES.flatMap((f) =>
    ['elevation.surface', 'elevation.surface.overlay', `color.background.${f}`].flatMap((bg) => [
      [`color.text.${f}`, bg, TEXT, `${f} status text`],
      [`color.icon.${f}`, bg, UI, `${f} status icon`],
    ]),
  ),
];

function rgba(hex) {
  const h = hex.slice(1);
  const n = (i) => parseInt(h.slice(i, i + 2), 16);
  return { r: n(0), g: n(2), b: n(4), a: h.length === 8 ? n(6) / 255 : 1 };
}

const over = (top, under) => ({ r: top.r * top.a + under.r * (1 - top.a), g: top.g * top.a + under.g * (1 - top.a), b: top.b * top.a + under.b * (1 - top.a), a: 1 });

function luminance({ r, g, b }) {
  const lin = (c) => {
    const s = c / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

function ratio(a, b) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

let failed = 0;
for (const theme of THEMES) {
  const values = themeValues(theme);
  const get = (token) => {
    const v = values.get(cssVar(token));
    if (v === undefined) throw new Error(`check-contrast: ${token} (${cssVar(token)}) not found in atlassian-${theme}`);
    return rgba(v);
  };
  const surface = get('elevation.surface');
  const rows = PAIRS.map(([fg, bg, min, where]) => {
    const back = over(get(bg), surface);
    const r = ratio(over(get(fg), back), back);
    return { fg, bg, min, where, r, ok: r >= min };
  });
  const bad = rows.filter((x) => !x.ok);
  failed += bad.length;
  const narrowest = [...rows].sort((a, b) => a.r / a.min - b.r / b.min).slice(0, 3);
  console.log(`check-contrast ${theme}: ${rows.length - bad.length}/${rows.length} pairs pass; narrowest: ${narrowest.map((x) => `${x.fg} on ${x.bg} ${x.r.toFixed(2)}:1 (needs ${x.min})`).join('; ')}`);
  for (const x of bad) console.error(`  FAIL ${theme}: ${x.fg} on ${x.bg} = ${x.r.toFixed(2)}:1, needs ${x.min}:1 (${x.where})`);
}
if (failed > 0) process.exit(1);
