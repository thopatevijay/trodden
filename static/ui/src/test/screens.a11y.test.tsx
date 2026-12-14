// @vitest-environment jsdom
import { cleanup } from '@testing-library/react';
import { afterEach, describe, it } from 'vitest';
import { previewApp } from '../previewApp';
import { expectNoAxeViolations, renderScreen } from './axe';
import { SCREENS } from './screens';

afterEach(cleanup);

describe('axe: every screen × state has no serious or critical violations', () => {
  it.each(SCREENS.map((c) => [`${c.screen} · ${c.state}`, c] as const))('%s', async (_name, c) => {
    await renderScreen(previewApp(c.search), c.press?.() ?? []);
    await expectNoAxeViolations(document.body);
  });
});
