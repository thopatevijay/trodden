import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/** Runs scripts/check-i18n.mjs on a throwaway source tree. */
function check(files: Record<string, string>, catalogue: Record<string, string>): { code: number | null; out: string } {
  const dir = mkdtempSync(join(tmpdir(), 'check-i18n-'));
  mkdirSync(join(dir, 'i18n'));
  writeFileSync(join(dir, 'i18n/en.json'), JSON.stringify(catalogue));
  for (const [name, body] of Object.entries(files)) writeFileSync(join(dir, name), body);
  const r = spawnSync(process.execPath, ['scripts/check-i18n.mjs', '--src', dir], { encoding: 'utf8' });
  return { code: r.status, out: r.stdout + r.stderr };
}

const OK = `import { t } from './i18n/t';\nexport const A = () => <p aria-label={t('a.label')}>{t('a.title')}</p>;\n`;
const CAT = { 'a.title': 'Title', 'a.label': 'Label' };

describe('scripts/check-i18n.mjs', () => {
  it('passes a tree whose strings all come from the catalogue', () => {
    expect(check({ 'A.tsx': OK }, CAT)).toMatchObject({ code: 0 });
  });

  it('fails on a JSX text literal and a literal aria-label', () => {
    const r = check({ 'A.tsx': OK, 'B.tsx': `export const B = () => <button aria-label="Close">Save changes</button>;\n` }, CAT);
    expect(r.code).toBe(1);
    expect(r.out).toContain('JSX text literal "Save changes"');
    expect(r.out).toContain('literal aria-label="Close"');
  });

  it('fails on a key used in code but missing from en.json', () => {
    const r = check({ 'A.tsx': OK.replace("t('a.title')", "t('a.missing')") }, CAT);
    expect(r.code).toBe(1);
    expect(r.out).toContain('missing key "a.missing"');
    expect(r.out).toContain('unused key "a.title"');
  });

  it('ignores tests and the dev-only preview harness', () => {
    expect(check({ 'A.tsx': OK, 'A.test.tsx': 'export const T = () => <p>Fixture text</p>;\n', 'previewApp.tsx': 'export const P = () => <h1>Refund</h1>;\n' }, CAT)).toMatchObject({ code: 0 });
  });
});
