/**
 * Draft assembly: event log → `mine()` → `explainBranches()` → `Draft`. The one function the
 * collect consumer (M2-03) calls. Labels stay empty here; wording is M2-06's (ADR-0008).
 */
import type { Draft, Edge, Step } from '../draft';
import type { Case } from '../history';
import type { ProcedureId, RunId } from '../ids';
import { mine } from '../mining';
import type { DraftStep, MiningOptions, NoDominantPath, NotEnoughSignal } from '../mining/types';
import { explainBranches, type FieldMetaMap } from '../rules/decision-rules';

export interface BuildDraftOptions {
  readonly runId: RunId;
  readonly procedureId: ProcedureId;
  readonly mining?: MiningOptions;
  /** Field metadata by field ID; the only source of a threshold's currency. */
  readonly fields?: FieldMetaMap;
}

const unlabelled = (s: DraftStep): Step => ({ ...s, label: { deterministic: null, llm: null } });

/**
 * A draft, or mining's refusal passed through unchanged: `not-enough-signal` below 30 cases or 3
 * activities, `no-dominant-path` when no variant runs over kept edges.
 */
export function buildDraft(log: readonly Case[], options: BuildDraftOptions): Draft | NotEnoughSignal | NoDominantPath {
  const mined = mine(log, options.mining ?? {});
  if (mined.kind !== 'mined') return mined;
  const steps = [...mined.spine, ...mined.branchCandidates.map((b) => b.step)].map(unlabelled);
  const keys = new Set<string>(steps.map((s) => s.key));
  const edges: Edge[] = mined.edges
    .filter((e) => keys.has(e.from) && keys.has(e.to))
    .map((e) => ({ from: e.from as Edge['from'], to: e.to as Edge['to'], cases: e.cases }));
  return {
    runId: options.runId,
    procedureId: options.procedureId,
    N: mined.N,
    steps,
    edges,
    branches: explainBranches(log, mined, options.fields ?? {}),
    exceptions: [],
  };
}
