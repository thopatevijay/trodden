import { ensureMigrated } from '../../adapters/sql/migrate';
import { errorDetail, failRun, forgePipelineDeps, jsonLog, runIdOf, STEP, stepper, ERROR, type PipelineDeps, type RunResultV2 } from './pipeline';

/**
 * The `discovery-label` consumer (ADR-0005): reads only the stored aggregates and moves the run
 * `mining → labelling → drafted`. Idempotent on `run.step`.
 *
 * Seam for M2-06: `labelDraft` decides each step's wording. Today every step keeps its Jira name
 * (`labelSource: "deterministic"`); M2-06 replaces this function with the LLM labeller and writes its
 * output where it chooses. It must never change steps, branches or counts (ADR-0008).
 */
export type LabelSource = 'deterministic' | 'llm';
export type LabelDraft = (result: Extract<RunResultV2, { kind: 'draft' }>, runId: string) => Promise<{ readonly source: LabelSource }>;

export const deterministicLabels: LabelDraft = () => Promise.resolve({ source: 'deterministic' });

export type LabelOutcome = 'drafted' | 'failed' | 'noop';

export async function labelRun(runId: string, deps: PipelineDeps, labelDraft: LabelDraft = deterministicLabels): Promise<LabelOutcome> {
  const { store, now = Date.now, log = jsonLog } = deps;
  const run = await store.getRun(runId);
  if (run === null || run.step !== STEP.collected || run.state === 'drafted' || run.state === 'failed') return 'noop';
  const flow = stepper(store, run, now);
  const started = now();
  await store.startStep(runId, 'label', started);
  try {
    const json = await store.getResult(runId);
    const result = json === null ? null : (JSON.parse(json) as RunResultV2);
    if (result?.kind !== 'draft') throw new Error('no draft to label');
    if (flow.state === 'mining') await flow.advance('mined');
    const { source } = await labelDraft(result, runId);
    if (!(await flow.advance('labelled', { step: STEP.labelled, labelMs: now() - started }))) return 'noop';
    await store.finishStep(runId, 'label', { at: now(), outcome: source });
    await store.releaseActive(run.procedureId, runId);
    log({ event: 'label', runId, outcome: 'drafted', labelSource: source, ms: now() - started });
    return 'drafted';
  } catch (err: unknown) {
    await failRun(store, run, flow, ERROR.internal, errorDetail(err, ERROR.internal));
    await store.finishStep(runId, 'label', { at: now(), outcome: ERROR.internal });
    log({ event: 'label', runId, outcome: 'failed', code: ERROR.internal, ms: now() - started });
    return 'failed';
  }
}

/** Forge consumer: `consumer: [{ key, queue: discovery-label, function: discovery-label }]`. */
export async function handler(event: { body?: unknown }): Promise<void> {
  const runId = runIdOf(event);
  if (runId === null) return;
  const migrated = await ensureMigrated({ waitMs: 20_000, source: 'discovery-label' });
  if (migrated.state !== 'ready') throw new Error(`migrations not ready: ${migrated.state}`);
  await labelRun(runId, forgePipelineDeps());
}
