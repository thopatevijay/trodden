import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import en from './en.json';
import { t } from './t';

const ROOT = 'static/ui/src';
/** Every component source under pages/, components/ and screens/, recursively (tests excluded). */
const sources = ['pages', 'components', 'screens'].flatMap((d) =>
  (readdirSync(join(ROOT, d), { recursive: true }) as string[]).filter((f) => f.endsWith('.tsx') && !f.endsWith('.test.tsx')).map((f) => join(ROOT, d, f)),
);

describe('UI strings', () => {
  it('has no hard-coded user-facing literals in pages, components or screens', () => {
    expect(sources).toContain(join(ROOT, 'pages/draft-review/StepList.tsx'));
    for (const file of sources) {
      const src = readFileSync(file, 'utf8');
      // JSX text between tags, and literal aria-label / title / alt / placeholder attributes.
      const jsxText = [...src.matchAll(/>([^<>{}]*[A-Za-z][^<>{}]*)</g)].map((m) => (m[1] ?? '').trim()).filter((s) => s !== '' && !/[;()=&|?:]/.test(s));
      const attrs = [...src.matchAll(/\b(aria-label|title|alt|placeholder)="([^"]+)"/g)].map((m) => m[2]);
      expect(jsxText, file).toEqual([]);
      expect(attrs, file).toEqual([]);
    }
  });

  it('every t() key used exists in en.json', () => {
    for (const file of sources) {
      for (const m of readFileSync(file, 'utf8').matchAll(/\bt\('([^']+)'/g)) expect(Object.keys(en), file).toContain(m[1]);
    }
  });

  it('formats ICU plurals and numbers', () => {
    expect(t('evidence.badgeLong', { n: 9, total: 9 })).toBe('9 of 9 cases');
    expect(t('evidence.badgeLong', { n: 1, total: 1 })).toBe('1 of 1 case');
    expect(t('draft.meta.found', { count: 1200 })).toBe('Found from 1,200 resolved cases');
    expect(t('home.row.findAria', { workType: 'Task' })).toBe('Find the procedure for Task');
  });
});
