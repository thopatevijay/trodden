import type { AllowedSets, SopMapping } from '../../domain/sop';
import { NONE, validateMappings } from '../../domain/sop';
import { forgeHarnessDeps, runTool, type FallbackReason, type HarnessDeps, type Usage } from './harness';

/**
 * SOP mapping through the M2-06 harness (M3-01, ADR-0008, ADR-0012, ADR-0022). The model only maps
 * each sentence to an allowed step key, or to an allowed activity with an optional condition in the
 * fixed grammar, or to nothing. It never returns a number of cases: the tool schema has no such field,
 * and every count is computed by the domain core. SOP text and Jira names go inside the untrusted-data
 * envelope; the system message is fixed text written here.
 */

export { SOP_ENVELOPE_CLOSE, SOP_ENVELOPE_OPEN, SOP_PROMPT_V1, SOP_PROMPT_VERSION, SOP_TOOL, sopEnvelope, type SopEnvelope } from '../../domain/sop/prompt';
import { SOP_PROMPT_V1, SOP_TOOL, sopEnvelope, type SopEnvelope } from '../../domain/sop/prompt';

export type SopMapResult =
  | { readonly source: 'llm'; readonly mappings: readonly SopMapping[]; readonly dropped: number; readonly calls: number; readonly usage: Usage }
  | { readonly source: 'fallback'; readonly reason: FallbackReason; readonly mappings: readonly SopMapping[]; readonly calls: number; readonly usage: Usage };

export interface MapSopInput {
  /** The run the tokens are counted on (the procedure's draft or version run). */
  readonly runId: string;
  readonly envelope: SopEnvelope;
  readonly allowed: AllowedSets;
  /** The run's call budget for this mapping (calls already used + the SOP allowance). */
  readonly maxCalls: number;
}

/** Calls allowed for one SOP mapping, retries included. */
export const SOP_MAX_CALLS = 2;
/** Room for up to 150 short mappings. */
export const SOP_MAX_OUTPUT_TOKENS = 4_096;

/**
 * Maps every sentence. On any fallback (kill switch, cap, call budget, moderation, timeout, invalid
 * output) every sentence is `none` ("couldn't match"): the owner can still map by hand.
 */
export async function mapSop(input: MapSopInput, deps: HarnessDeps = forgeHarnessDeps()): Promise<SopMapResult> {
  const count = input.envelope.sentences.length;
  let dropped = 0;
  const r = await runTool(
    {
      runId: input.runId,
      purpose: 'sop',
      system: SOP_PROMPT_V1,
      dataEnvelope: sopEnvelope(input.envelope),
      tool: SOP_TOOL,
      maxCalls: input.maxCalls,
      maxOutputTokens: SOP_MAX_OUTPUT_TOKENS,
      validate: (args) => {
        const v = validateMappings(args, count, input.allowed);
        if (v === null) return { error: 'no_mappings' };
        dropped = v.dropped;
        return { ok: v.mappings };
      },
    },
    deps,
  );
  if ('ok' in r) return { source: 'llm', mappings: r.ok, dropped, calls: r.calls, usage: r.usage };
  return { source: 'fallback', reason: r.fallback, mappings: Array.from({ length: count }, () => NONE), calls: r.calls, usage: r.usage };
}
