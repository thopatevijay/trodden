// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { cleanup } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { previewApp } from '../previewApp';
import { renderScreen } from '../test/axe';
import { pseudoMessage } from '../test/pseudo';
import { SCREENS } from '../test/screens';
import { t } from '.';

// The catalogue every component reads is swapped for the pseudo-locale, for this file only.
vi.mock('./en.json', async (importOriginal) => {
  const { pseudoLocalize } = await import('../test/pseudo');
  const original = await importOriginal<{ default: Record<string, string> }>();
  return { default: pseudoLocalize(original.default) };
});

afterEach(cleanup);

describe('pseudo-locale', () => {
  it('accents text, keeps ICU arguments and plural keywords, and expands by 40%', () => {
    expect(pseudoMessage('Save')).toBe('[Šàṽé~~]');
    expect(pseudoMessage('{n, plural, one {# case} other {# cases}}')).toBe('{n, plural, one {# çàšé} other {# çàšéš}}'.replace(/^/, '[') + '~~~~]');
  });

  it('t() formats plurals through the pseudo catalogue', () => {
    expect(t('evidence.badgeLong', { n: 1, total: 1 })).toBe('[1 öƒ 1 çàšé~~~~~]');
    expect(t('evidence.badgeLong', { n: 9, total: 9 })).toBe('[9 öƒ 9 çàšéš~~~~~]');
  });

  it.each(SCREENS.map((c) => [`${c.screen} · ${c.state}`, c] as const))('renders %s without throwing, in pseudo text only', async (_name, c) => {
    await renderScreen(previewApp(c.search), c.press?.() ?? []);
    const text = document.body.textContent ?? '';
    expect(text).toMatch(/\[[^\]]+\]/);
    // No catalogue message reaches the screen in English: a copy that bypasses t() would show here.
    expect(ENGLISH.filter((m) => text.includes(m))).toEqual([]);
  });
});

/** English catalogue messages long enough to be unambiguous (no ICU arguments), to catch copies that bypass t(). */
const ENGLISH = Object.values(JSON.parse(readFileSync('static/ui/src/i18n/en.json', 'utf8')) as Record<string, string>).filter((m) => m.length >= 16 && !m.includes('{'));
