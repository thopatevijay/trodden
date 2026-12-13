/**
 * Pure parsing of a `@forge/llm` 1.1.1 chat result (M0-04 recordings), shared by the harness and the
 * injection evals. No Forge import: the shape is restated structurally, so evals stay offline.
 */

export const FALLBACK_REASONS = ['kill_switch', 'cap_reached', 'max_calls', 'timeout', 'moderated', 'invalid_output', 'llm_error'] as const;
export type FallbackReason = (typeof FALLBACK_REASONS)[number];

/** The parts of a `ChatResponse` read here; `arguments` is a JSON string in 1.1.1 (an object in its types). */
export interface ChatLike {
  readonly choices: readonly { readonly finish_reason: string; readonly message: { readonly tool_calls?: readonly { readonly function: { readonly name: string; readonly arguments: unknown } }[] } }[];
}

export class Timeout extends Error {}

const MODERATION = /moderat|content[_ ]?filter|guardrail|safety|harmful|refusal|blocked/i;

/** A thrown error's reason: `timeout`, `moderated` (a moderation or guardrail code) or `llm_error`. */
export function errorReason(err: unknown): FallbackReason {
  if (err instanceof Timeout) return 'timeout';
  const e = typeof err === 'object' && err !== null ? (err as { code?: unknown; status?: unknown; name?: unknown }) : {};
  if (e.status === 451 || (typeof e.code === 'string' && MODERATION.test(e.code))) return 'moderated';
  return 'llm_error';
}

/** The forced tool call's arguments, or the reason there are none. */
export function toolArguments(res: ChatLike, toolName: string): { args: unknown } | { reason: FallbackReason } {
  const choice = res.choices[0];
  if (choice === undefined) return { reason: 'invalid_output' };
  if (MODERATION.test(choice.finish_reason)) return { reason: 'moderated' };
  // `max_tokens` comes with a truncated call whose arguments are "{}" (M0-04 L10): never accepted.
  if (choice.finish_reason !== 'tool_use') return { reason: 'invalid_output' };
  const call = choice.message.tool_calls?.find((c) => c.function.name === toolName);
  if (call === undefined) return { reason: 'invalid_output' };
  const raw: unknown = call.function.arguments;
  if (typeof raw !== 'string') return { args: raw };
  try {
    return { args: JSON.parse(raw) as unknown };
  } catch {
    return { reason: 'invalid_output' };
  }
}

