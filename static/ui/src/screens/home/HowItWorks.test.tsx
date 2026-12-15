// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import axe from 'axe-core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { t } from '../../i18n/t';
import { HowItWorks, WIDE } from './HowItWorks';

afterEach(() => (cleanup(), vi.unstubAllGlobals()));

/** A matchMedia whose WIDE query answers `wide`, and that can report a resize. */
function stubMedia(wide: boolean) {
  const listeners = new Set<() => void>();
  const mql = { media: WIDE, get matches() { return wide; }, addEventListener: (_: string, f: () => void) => listeners.add(f), removeEventListener: (_: string, f: () => void) => listeners.delete(f) };
  vi.stubGlobal('matchMedia', () => mql);
  return { resize: (w: boolean) => act(() => ((wide = w), listeners.forEach((f) => f()))) };
}

async function expectAccessible(container: HTMLElement): Promise<void> {
  const result = await axe.run(container, { resultTypes: ['violations'] });
  expect(result.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => `${v.id}: ${v.help}`)).toEqual([]);
}

describe('How it works (home.md)', () => {
  it('from md up: the right rail with its heading and the numbered steps', async () => {
    stubMedia(true);
    const { container } = render(<HowItWorks />);
    expect(screen.getByRole('complementary', { name: t('home.how.title') })).toBeTruthy();
    expect(screen.getAllByRole('listitem')).toHaveLength(3);
    await expectAccessible(container);
  });

  it('below md: a collapsed section, opened by its summary; one copy of the steps at any width', async () => {
    const media = stubMedia(false);
    const { container } = render(<HowItWorks />);
    const details = container.querySelector('details') as HTMLDetailsElement;
    expect(details.open).toBe(false);
    expect(screen.queryByRole('complementary')).toBeNull();
    fireEvent.click(screen.getByText(t('home.how.toggle')));
    expect(screen.getAllByText(t('home.how.1'))).toHaveLength(1);
    await expectAccessible(container);
    media.resize(true);
    expect(container.querySelector('details')).toBeNull();
    expect(screen.getAllByText(t('home.how.1'))).toHaveLength(1);
  });
});
