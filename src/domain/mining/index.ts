/**
 * `mine()`: event log → spine, branch candidates, rework loops, variants and outliers (ADR-0007,
 * ADR-0027). Deterministic: the same log in any case or event order gives a deep-equal result.
 */
import { compareIds } from '../ids';
import { buildDfg } from './dfg';
import { assertTheta, filterEdges } from './filter';
import { collapseCase, reworkLoops } from './rework';
import { checkSignal } from './signal';
import { branchCandidates, draftStep, findSpine } from './spine';
import { DEFAULT_FLIP_WINDOW_MS, DEFAULT_THETA, MiningOptionsError, type EventLog, type MiningOptions, type MiningResult } from './types';
import { buildVariants, outlierCases } from './variants';

function resolveOptions(options: MiningOptions): { theta: number; flipWindowMs: number } {
  const theta = options.theta ?? DEFAULT_THETA;
  const flipWindowMs = options.flipWindowMs ?? DEFAULT_FLIP_WINDOW_MS;
  assertTheta(theta);
  if (!Number.isFinite(flipWindowMs) || flipWindowMs < 0) throw new MiningOptionsError('flipWindowMs', flipWindowMs);
  return { theta, flipWindowMs };
}

/** Throws `MiningOptionsError` on bad options; never throws on the log itself. */
export function mine(log: EventLog, options: MiningOptions = {}): MiningResult {
  const { theta, flipWindowMs } = resolveOptions(options);
  const cases = [...log].sort((a, b) => compareIds(a.issueId, b.issueId)).map((c) => collapseCase(c, flipWindowMs));
  const refusal = checkSignal(cases);
  if (refusal !== null) return refusal;

  const { kept, dropped } = filterEdges(buildDfg(cases), theta);
  const variants = buildVariants(cases);
  const parts = {
    N: cases.length,
    theta,
    flipWindowMs,
    edges: kept,
    filteredEdges: dropped,
    variants,
    outliers: outlierCases(variants),
    reworkLoops: reworkLoops(cases),
  };
  const spine = findSpine(variants, kept);
  if (spine === null) return { kind: 'no-dominant-path', ...parts };
  return {
    kind: 'mined',
    ...parts,
    spine: spine.trace.map((a) => draftStep(a, cases)),
    branchCandidates: branchCandidates(spine.trace, kept, cases),
  };
}

export * from './types';
export { buildDfg } from './dfg';
export { filterEdges } from './filter';
export { collapseCase, mergeQuickFlips, reworkLoops } from './rework';
export { checkSignal } from './signal';
export { buildVariants, outlierThreshold } from './variants';
