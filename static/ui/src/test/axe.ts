/**
 * The axe harness (ADR-0010, M3-09): renders a component in jsdom and fails on any serious or critical
 * violation. jsdom can't lay out or compute colour, so `color-contrast` and target-size rules are
 * checked elsewhere (scripts/check-contrast.mjs and the Phase 6b review).
 */
import { act, fireEvent, render, screen, type RenderResult } from '@testing-library/react';
import axe from 'axe-core';
import type { ReactElement } from 'react';
import { expect } from 'vitest';

const BLOCKING = new Set(['serious', 'critical']);

/** Flushes pending promises (resolver answers) a few times so the screen reaches its settled state. */
export async function settle(rounds = 4): Promise<void> {
  for (let i = 0; i < rounds; i++) await act(() => Promise.resolve());
}

/** The serious or critical violations axe finds in `node`, as `rule: target` lines (readable in a failure). */
export async function blockingViolations(node: Element): Promise<string[]> {
  const result = await axe.run(node, { resultTypes: ['violations'], rules: { 'color-contrast': { enabled: false } } });
  return result.violations
    .filter((v) => BLOCKING.has(v.impact ?? ''))
    .flatMap((v) => v.nodes.map((n) => `${v.id} (${v.impact ?? ''}): ${n.target.join(' ')}`));
}

export async function expectNoAxeViolations(node: Element = document.body): Promise<void> {
  expect(await blockingViolations(node)).toEqual([]);
}

/** Renders `el`, settles, presses each named button in turn (a dialog or popover opened from the page), and returns the render. */
export async function renderScreen(el: ReactElement, press: readonly (string | RegExp)[] = []): Promise<RenderResult> {
  const r = render(el);
  await settle();
  for (const name of press) {
    const [button] = await screen.findAllByRole('button', { name });
    if (button === undefined) throw new Error(`no button named ${String(name)}`);
    fireEvent.click(button);
    await settle();
  }
  return r;
}
