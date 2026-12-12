/**
 * Discovery eval (ADR-0014): every procedure × noise configuration × size × seed through the real
 * `buildDraft()`. Writes `results.json` and `docs/evidence/discovery-eval.md`, then gates.
 * `npm run eval:baseline` (TRODDEN_EVAL_WRITE_BASELINE=1) rewrites the baseline; nothing else does.
 *
 * Writes: tracked evidence (`docs/evidence/discovery-eval.md`, `evals/discovery/results.json`) is
 * written only by `npm run eval:write` (TRODDEN_EVAL_WRITE=1) or `npm run eval:baseline`. A plain
 * `npm run eval` (CI, landing-checks) gates and writes its fresh report to the OS temp directory, so it
 * leaves the working tree clean.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import type { ProcedureId, RunId } from '../../src/domain/ids';
import type { DfgEdge } from '../../src/domain/mining/types';
import { generateLog, NOISE_KINDS, type GroundTruth, type Noise } from './generator';
import { aggregate, LEVELS, markdown, SEEDS, SINGLE_KIND_RATE, SIZES, toBaseline, violations, type Baseline, type Row } from './report';
import { score } from './score';

const DIR = 'evals/discovery';
const ids = { runId: 'eval' as RunId, procedureId: 'eval' as ProcedureId };
const BROKEN_THETA = process.env.TRODDEN_EVAL_BROKEN_THETA;

/**
 * Test-only regression check: θ outside 0.05–0.10 is refused by the domain, so the override replaces
 * the filter module for this run only. Never set in CI.
 */
async function loadBuildDraft(): Promise<typeof import('../../src/domain/discovery/draft').buildDraft> {
  if (BROKEN_THETA !== undefined) {
    vi.doMock('../../src/domain/mining/filter', () => ({
      assertTheta: () => undefined,
      filterEdges: (edges: readonly DfgEdge[], theta: number) => {
        const out = new Map<string, Set<string>>();
        for (const e of edges) out.set(e.from, new Set([...(out.get(e.from) ?? []), ...e.evidenceKeys]));
        const keep = (e: DfgEdge) => e.cases >= Math.max(2, theta * (out.get(e.from)?.size ?? 0));
        return { kept: edges.filter(keep), dropped: edges.filter((e) => !keep(e)) };
      },
    }));
  }
  return (await import('../../src/domain/discovery/draft')).buildDraft;
}

function truths(): GroundTruth[] {
  return readdirSync(join(DIR, 'ground-truths'))
    .filter((f) => f.endsWith('.json'))
    .sort()
    .map((f) => JSON.parse(readFileSync(join(DIR, 'ground-truths', f), 'utf8')) as GroundTruth);
}

function configs(): [string, Noise][] {
  const all = (p: number): Noise => Object.fromEntries(NOISE_KINDS.map((k) => [k, p]));
  return [...Object.entries(LEVELS).map(([l, p]): [string, Noise] => [l, all(p)]), ...NOISE_KINDS.map((k): [string, Noise] => [k, { [k]: SINGLE_KIND_RATE }])];
}

/** Where a plain run writes its report: outside the repository, so the tree stays clean. */
function untrackedOutputs(): { results: string; report: string } {
  const dir = join(tmpdir(), 'trodden-eval');
  mkdirSync(dir, { recursive: true });
  return { results: join(dir, 'results.json'), report: join(dir, 'discovery-eval.md') };
}

function commit(): string {
  try {
    const sha = execFileSync('git', ['rev-parse', '--short', 'HEAD'], { encoding: 'utf8' }).trim();
    const dirty = execFileSync('git', ['status', '--porcelain', '--', 'src', 'evals', ':!evals/discovery/results.json', ':!evals/discovery/baseline.json'], { encoding: 'utf8' }).trim() !== '';
    return dirty ? `${sha}+dirty` : sha;
  } catch {
    return 'unknown';
  }
}

describe('discovery eval', () => {
  it('meets every threshold per noise level and stays within 0.02 of the baseline', async () => {
    const buildDraft = await loadBuildDraft();
    const mining = BROKEN_THETA === undefined ? {} : { mining: { theta: Number(BROKEN_THETA) } };
    const procedures = truths();
    const rows: Row[] = [];
    for (const [config, noise] of configs()) {
      for (const size of SIZES) {
        const scores = procedures.flatMap((truth) =>
          Array.from({ length: SEEDS }, (_, i) => {
            const log = generateLog(truth, { cases: size, seed: i + 1, noise });
            return { procedure: truth.name, score: score(truth, buildDraft(log, { ...ids, ...mining }), log) };
          }),
        );
        rows.push(aggregate(config, size, scores));
      }
    }
    const baselinePath = join(DIR, 'baseline.json');
    const writeBaseline = process.env.TRODDEN_EVAL_WRITE_BASELINE === '1';
    const baseline = !writeBaseline && existsSync(baselinePath) ? (JSON.parse(readFileSync(baselinePath, 'utf8')) as Baseline) : null;
    const failures = violations(rows, baseline);
    const sha = commit();
    const writeTracked = writeBaseline || process.env.TRODDEN_EVAL_WRITE === '1';
    const out = writeTracked ? { results: join(DIR, 'results.json'), report: 'docs/evidence/discovery-eval.md' } : untrackedOutputs();
    writeFileSync(out.results, `${JSON.stringify({ commit: sha, seeds: SEEDS, sizes: SIZES, rows }, null, 1)}\n`);
    writeFileSync(out.report, markdown(rows, { sha, procedures: procedures.map((p) => p.name), failures }));
    if (!writeTracked) console.log(`discovery eval report: ${out.report} (run \`npm run eval:write\` to update the tracked evidence)`);
    if (writeBaseline) writeFileSync(baselinePath, `${JSON.stringify(toBaseline(rows), null, 1)}\n`);
    expect(failures).toEqual([]);
  });
});
