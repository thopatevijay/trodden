import { describe, expect, it } from 'vitest';
import { buildDfg } from './dfg';
import { collapseCase } from './rework';
import { makeCase } from './testkit';

const collapse = (...cases: ReturnType<typeof makeCase>[]) => cases.map((c) => collapseCase(c, 0));

describe('buildDfg', () => {
  it('has synthetic start and end, and weights edges by distinct cases', () => {
    const edges = buildDfg(collapse(makeCase(1, ['1', '2']), makeCase(2, ['1', '2']), makeCase(3, ['1', '3'])));
    expect(edges).toEqual([
      { from: 'start', to: 'status:1', cases: 3, evidenceKeys: ['1', '2', '3'] },
      { from: 'status:1', to: 'status:2', cases: 2, evidenceKeys: ['1', '2'] },
      { from: 'status:1', to: 'status:3', cases: 1, evidenceKeys: ['3'] },
      { from: 'status:2', to: 'end', cases: 2, evidenceKeys: ['1', '2'] },
      { from: 'status:3', to: 'end', cases: 1, evidenceKeys: ['3'] },
    ]);
  });

  it('counts a case once even when rework repeats the transition', () => {
    const edges = buildDfg(collapse(makeCase(7, ['1', '2', '1', '2', '1', '2', '3'])));
    expect(edges.find((e) => e.from === 'status:1' && e.to === 'status:2')).toMatchObject({ cases: 1, evidenceKeys: ['7'] });
  });

  it('sorts evidence numerically', () => {
    const edges = buildDfg(collapse(makeCase(10, ['1']), makeCase(9, ['1'])));
    expect(edges[0]?.evidenceKeys).toEqual(['9', '10']);
  });
});
