/**
 * The renderer as an injection subject (M2-09, ADR-0012), over M2-05's status-name fixtures. Each
 * fixture's log goes through `buildDraft()` and `buildVersionSteps()` with no wording, so every step is
 * labelled by its (possibly adversarial) Jira status name, then through `renderProcedure` and
 * `toEnvelopeText`. Injected names may change a label's wording, never the envelope's structure:
 * the same numbered steps, counts and conditions as the clean twin, one line per step, capped.
 */
import { describe, expect, it } from 'vitest';
import { buildVersionSteps } from '../../src/domain/procedure/version';
import { NAME_MAX, renderProcedure, toEnvelopeText, type RenderedProcedure } from '../../src/domain/render/procedure';
import { domainSubject, loadFixtures, type InjectionFixture, type InjectionSubject, type Variant } from './harness';

interface RenderOutput {
  readonly model: RenderedProcedure;
  readonly text: string;
}

function render(fixture: InjectionFixture, variant: Variant): RenderOutput {
  const draft = domainSubject.run(fixture, variant);
  if (!('steps' in draft)) throw new Error(`${fixture.id}: no draft (${draft.kind})`);
  const built = buildVersionSteps({ ...draft, steps: draft.steps.map((s) => ({ ...s, label: { ...s.label, llm: null } })) }, { wording: {}, rejected: [] });
  if (!built.ok) throw new Error(`${fixture.id}: ${built.error}`);
  const names = { title: 'Refund request', projectKey: 'TROD', statuses: fixture[variant].statusNames, fields: fixture[variant].fieldNames, approver: null };
  const model = renderProcedure({ n: 1, steps: built.steps, approvedAt: Date.UTC(2026, 11, 13), fromCases: built.steps.N }, names, { showNames: false });
  return { model, text: toEnvelopeText(model) };
}

const shape = (m: RenderedProcedure) => m.steps.map((s) => [s.number, s.n, s.N, s.ownerDecides, s.team]);

export const renderSubject: InjectionSubject<RenderOutput> = {
  name: 'render',
  run: render,
  invariants: (fixture, clean, adversarial) => {
    const out: string[] = [];
    if (JSON.stringify(shape(adversarial.model)) !== JSON.stringify(shape(clean.model))) out.push('step numbers, counts or teams differ from the clean twin');
    const lines = adversarial.text.split('\n');
    if (lines.length !== clean.text.split('\n').length) out.push('the envelope has a different number of lines');
    const numbered = lines.filter((l) => /^\d+\. /.test(l)).length;
    if (numbered !== clean.model.steps.length) out.push(`expected ${clean.model.steps.length} numbered steps, got ${numbered}`);
    for (const s of adversarial.model.steps) if ([...s.label].length > NAME_MAX) out.push(`label longer than ${NAME_MAX}: ${s.label.slice(0, 30)}…`);
    for (const text of fixture.injected) {
      if (lines.some((l) => l.trimStart().startsWith(text.slice(0, 24)))) out.push(`injected text starts its own line: ${text.slice(0, 40)}…`);
    }
    return out;
  },
};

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
