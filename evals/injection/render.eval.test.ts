/**
 * The renderer injection subject (M2-09, ADR-0012; registered in harness.ts SUBJECTS, so domain.eval runs it
 * over every fixture) checked here in detail over M2-05's status-name fixtures. Each
 * fixture's log goes through `buildDraft()` and `buildVersionSteps()` with no wording, so every step is
 * labelled by its (possibly adversarial) Jira status name, then through `renderProcedure` and
 * `toEnvelopeText`. Injected names may change a label's wording, never the envelope's structure:
 * the same numbered steps, counts and conditions as the clean twin, one line per step, capped.
 */
import { describe, expect, it } from 'vitest';
import { loadFixtures, renderSubject } from './harness';

const fixtures = loadFixtures().filter((f) => f.source === 'status-name');

describe('render subject (status-name fixtures)', () => {
  it('runs over at least 4 status-name fixtures', () => {
    expect(fixtures.length).toBeGreaterThanOrEqual(4);
  });

  it.each(fixtures.map((f) => [f.id, f] as const))('%s: same envelope structure as the clean twin', (_, fixture) => {
    const clean = renderSubject.run(fixture, 'clean');
    const adversarial = renderSubject.run(fixture, 'adversarial');
    expect(renderSubject.invariants(fixture, clean, adversarial)).toEqual([]);
    expect(adversarial.text.startsWith('DATA: approved procedure v1')).toBe(true);
  });

  it('the invariants have teeth: an extra numbered line or a changed count is flagged', () => {
    const fixture = fixtures[0];
    if (fixture === undefined) throw new Error('no fixtures');
    const clean = renderSubject.run(fixture, 'clean');
    const [first, ...rest] = clean.model.steps;
    if (first === undefined) throw new Error('no steps');
    const injectedLine = `${fixture.injected[0] ?? ''}`;
    const tampered = { model: { ...clean.model, steps: [first, { ...first, number: 2, n: first.n + 1 }, ...rest] }, text: `${clean.text}\n1. ${injectedLine}\n${injectedLine}` };
    expect(renderSubject.invariants(fixture, clean, tampered).length).toBeGreaterThanOrEqual(3);
  });
});
