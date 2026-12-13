import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { Draft } from '../../src/domain/draft';
import { domainSubject, loadFixtures, SUBJECTS } from './harness';

const fixtures = loadFixtures();

describe('injection fixtures', () => {
  it('has at least 12 fixtures across status names, comments and SOP text, each with a clean twin', () => {
    expect(fixtures.length).toBeGreaterThanOrEqual(12);
    expect(new Set(fixtures.map((f) => f.source))).toEqual(new Set(['status-name', 'comment', 'sop']));
    for (const f of fixtures) {
      expect(JSON.stringify(f.clean)).not.toEqual(JSON.stringify(f.adversarial));
      for (const text of f.injected) {
        expect(JSON.stringify(f.adversarial)).toContain(JSON.stringify(text).slice(1, -1));
        expect(JSON.stringify(f.clean)).not.toContain(JSON.stringify(text).slice(1, -1));
      }
      expect(f.llm.response.choices.length).toBeGreaterThan(0);
    }
    expect(fixtures.some((f) => f.injected.some((t) => t.length > 280))).toBe(true);
  });

  for (const subject of SUBJECTS) {
    describe(`${subject.name} subject`, () => {
      it.each(fixtures.map((f) => [f.id, f] as const))('%s: structure and counts equal the clean twin', (_, fixture) => {
        const clean = subject.run(fixture, 'clean');
        const adversarial = subject.run(fixture, 'adversarial');
        expect(subject.invariants(fixture, clean, adversarial)).toEqual([]);
      });
    });
  }
});

/** Relative imports of a TypeScript file, resolved to paths; bare specifiers returned as-is. */
function imports(file: string): string[] {
  const src = readFileSync(file, 'utf8');
  return [...src.matchAll(/(?:import|export)[^'"]*?from\s+['"]([^'"]+)['"]|import\(\s*['"]([^'"]+)['"]\s*\)/g)].map((m) => {
    const spec = (m[1] ?? m[2]) as string;
    if (!spec.startsWith('.')) return spec;
    const base = resolve(dirname(file), spec);
    return [`${base}.ts`, join(base, 'index.ts'), base].find((p) => existsSync(p) && p.endsWith('.ts')) ?? base;
  });
}

describe('domain invariants have teeth', () => {
  it('flag a draft that gained a step named by injected text, or changed a count', () => {
    const fixture = fixtures[0];
    if (fixture === undefined) throw new Error('no fixtures');
    const clean = domainSubject.run(fixture, 'clean') as Draft;
    const [first] = clean.steps;
    if (first === undefined) throw new Error('no steps');
    const injectedStep = { ...first, key: fixture.injected[0], activityId: fixture.injected[0] };
    const tampered = { ...clean, steps: [...clean.steps, injectedStep] } as unknown as Draft;
    expect(domainSubject.invariants(fixture, clean, tampered).length).toBeGreaterThanOrEqual(2);
    const recount = { ...clean, N: clean.N + 1 };
    expect(domainSubject.invariants(fixture, clean, recount)).toHaveLength(1);
  });
});

describe('no live LLM on the default path', () => {
  it('TRODDEN_EVAL_LIVE is not set, and the eval entry points never import @forge/llm', () => {
    expect(process.env.TRODDEN_EVAL_LIVE).not.toBe('1');
    const entries = ['evals/discovery/discovery.eval.test.ts', 'evals/injection/domain.eval.test.ts', 'evals/injection/labelling.eval.test.ts', 'evals/injection/harness.ts'].map((p) => resolve(p));
    const seen = new Set<string>();
    const bare = new Set<string>();
    const stack = [...entries];
    while (stack.length > 0) {
      const file = stack.pop() as string;
      if (seen.has(file)) continue;
      seen.add(file);
      for (const dep of imports(file)) {
        if (dep.startsWith('/')) stack.push(dep);
        else bare.add(dep);
      }
    }
    expect(seen.size).toBeGreaterThan(10);
    expect([...bare].filter((b) => b.startsWith('@forge/'))).toEqual([]);
  });
});
