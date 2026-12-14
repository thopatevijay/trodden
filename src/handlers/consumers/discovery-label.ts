import type { JiraTransport } from '../../adapters/jira/http';
import { metered } from '../../adapters/jira/points';
import { statusNames } from '../../adapters/jira/issueTypes';
import { forgeHarnessDeps, runTool, type FallbackReason, type HarnessDeps } from '../../adapters/llm/harness';
import { ensureMigrated } from '../../adapters/sql/migrate';
import { writeRunLabels } from '../../adapters/sql/runs';
import { parseStatusId, type ProjectId, type StatusId } from '../../domain/ids';
import { mergeProposals, type MergeProposal } from '../../domain/labelling/apply';
import { envelopeSteps, LABEL_PROMPT_V1, LABEL_PROMPT_VERSION, LABEL_TOOL, labelEnvelope } from '../../domain/labelling/prompt';
import { validateLabels } from '../../domain/labelling/schema';
import { forgeSuggestDeps, queueSuggest } from './discovery/suggest';
import { errorDetail, failRun, forgePipelineDeps, jsonLog, runIdOf, STEP, stepper, ERROR, type PipelineDeps, type RunResultV2 } from './pipeline';

/**
 * The `discovery-label` consumer (ADR-0005): reads only the stored aggregates and moves the run
 * `mining → labelling → drafted`. Idempotent on `run.step`.
 *
 * `labelDraft` decides each step's wording. The product path is `llmLabels` (M2-06): one `runTool`
 * call per run through the harness, accepted wording written once to `run_label`. On any fallback the
 * run is still drafted, with Jira names, and `run_step` `label.outcome` records `fallback:<reason>`.
 * Wording never changes steps, branches or counts (ADR-0008): `run_result` is never rewritten.
 */
export type LabelSource = 'deterministic' | 'llm';
export interface Labelled {
  readonly source: LabelSource;
  /** Why the LLM wording was not used (`labelFallbackReason`). */
  readonly fallback?: FallbackReason;
}
export type LabelDraft = (result: Extract<RunResultV2, { kind: 'draft' }>, runId: string, projectId: string) => Promise<Labelled>;

export const deterministicLabels: LabelDraft = () => Promise.resolve({ source: 'deterministic' });

/** Calls per run for labelling: one, plus one retry on `invalid_output`. */
export const LABEL_MAX_CALLS = 2;

/** What `run_label.labels_json` holds. */
export interface RunLabels {
  readonly version: 1;
  readonly prompt: typeof LABEL_PROMPT_VERSION;
  /** Accepted LLM labels by step key. */
  readonly labels: Readonly<Record<string, string>>;
  /** Merge proposals for the owner; never applied to the draft. */
  readonly merges: readonly MergeProposal[];
  readonly dropped: number;
}

export interface LlmLabelDeps {
  /** Jira as the app: status names for the data envelope. */
  readonly jira: JiraTransport;
  readonly harness?: HarnessDeps;
  readonly writeLabels?: (runId: string, json: string, at: number) => Promise<boolean>;
  readonly now?: () => number;
  readonly log?: (line: Record<string, unknown>) => void;
}

/** The LLM labeller: never throws; anything unexpected is `llm_error` and the run keeps Jira names. */
export function llmLabels(deps: LlmLabelDeps): LabelDraft {
  const { jira, writeLabels = writeRunLabels, now = Date.now, log = jsonLog } = deps;
  return async (result, runId, projectId) => {
    try {
      const names = await statusNames(jira, projectId as ProjectId).catch(() => new Map<StatusId, string>());
      const nameOf = (activityId: string): string => {
        const id = parseStatusId(activityId.replace(/^status:/, ''));
        return (id === null ? undefined : names.get(id)) ?? activityId;
      };
      const r = await runTool(
        {
          runId,
          purpose: 'label',
          system: LABEL_PROMPT_V1,
          dataEnvelope: labelEnvelope(envelopeSteps(result.draft, nameOf)),
          tool: LABEL_TOOL,
          validate: (args) => validateLabels(args, result.draft),
          maxCalls: LABEL_MAX_CALLS,
        },
        deps.harness ?? forgeHarnessDeps(),
      );
      if (!('ok' in r)) return { source: 'deterministic', fallback: r.fallback };
      const stored: RunLabels = {
        version: 1,
        prompt: LABEL_PROMPT_VERSION,
        labels: Object.fromEntries(r.ok.labels.map((l) => [l.stepKey, l.label])),
        merges: mergeProposals(result.draft, r.ok.merges),
        dropped: r.ok.dropped,
      };
      await writeLabels(runId, JSON.stringify(stored), now());
      log({ event: 'label_applied', runId, purpose: 'label', steps: r.ok.labels.length, dropped: r.ok.dropped, merges: stored.merges.length });
      return { source: 'llm' };
    } catch {
      return { source: 'deterministic', fallback: 'llm_error' };
    }
  };
}

/** `run_step` `label.outcome`, read by `labelInfo()` in the draft resolver (M2-07). */
export const labelOutcome = (l: Labelled): string => (l.fallback === undefined ? l.source : `fallback:${l.fallback}`);

export type LabelOutcome = 'drafted' | 'failed' | 'noop';

/** Called once the run is drafted (M3-08 queues the optional `suggest` step); it must never throw. */
export type AfterDrafted = (runId: string, procedureId: string) => Promise<unknown>;

export async function labelRun(runId: string, deps: PipelineDeps, labelDraft: LabelDraft = deterministicLabels, afterDrafted?: AfterDrafted): Promise<LabelOutcome> {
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
    const labelled = await labelDraft(result, runId, run.projectId);
    if (!(await flow.advance('labelled', { step: STEP.labelled, labelMs: now() - started }))) return 'noop';
    await store.finishStep(runId, 'label', { at: now(), outcome: labelOutcome(labelled) });
    await store.releaseActive(run.procedureId, runId);
    log({ event: 'label', runId, outcome: 'drafted', labelSource: labelled.source, ...(labelled.fallback === undefined ? {} : { fallback: labelled.fallback }), ms: now() - started, wallMs: now() - run.createdAt });
    if (afterDrafted !== undefined) await afterDrafted(runId, run.procedureId).catch(() => undefined);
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
  const deps = forgePipelineDeps();
  const suggest = forgeSuggestDeps();
  await labelRun(runId, deps, llmLabels({ jira: metered(deps.jira, { flow: 'discovery', runId }) }), (id, procedureId) => queueSuggest(id, procedureId, suggest));
}
