import type { ChatResponse, Prompt, ToolSchema } from '@forge/llm';
import { addTokens, forgeCounterStore, getDailyTokenCap, getKillSwitch, tokensToday } from '../kvs/settings';
import { forgeKvs, type DailyTokens } from '../kvs/store';
import { log as writeLog, type LogLevel } from '../log';
import { recordRunStep, runLlmCalls } from '../sql/runs';

/**
 * The agent harness (ADR-0008, ADR-0012, ADR-0013): the one wrapper every LLM step goes through.
 * Nobody else imports `@forge/llm`. Per call, in order:
 *  1. the kill switch, the daily token cap and the run's call budget are checked **before** the call;
 *  2. the tool call is forced (`tool_choice`) and the call has a timeout;
 *  3. the actual `usage` is added to the daily counter (one KVS transaction) and to the `run` row;
 *  4. the arguments are parsed (a JSON string in `@forge/llm` 1.1.1) and validated.
 * `invalid_output` is retried while the run has calls left; anything else falls back at once.
 * Logs carry the runId, purpose, reason and token counts, never prompt or response text.
 */

export const LLM_MODEL = 'claude-haiku-5-5';
export const DEFAULT_TIMEOUT_MS = 20_000;
export const DEFAULT_MAX_OUTPUT_TOKENS = 1_024;

export const FALLBACK_REASONS = ['kill_switch', 'cap_reached', 'max_calls', 'timeout', 'moderated', 'invalid_output', 'llm_error'] as const;
export type FallbackReason = (typeof FALLBACK_REASONS)[number];

/** Which product step is calling: labelling here; SOP mapping (M3-01) and comment suggestions (M3-08) later. */
export type LlmPurpose = 'label' | 'sop' | 'comments';

export interface Usage {
  readonly tokensIn: number;
  readonly tokensOut: number;
}

export type Validated<T> = { readonly ok: T } | { readonly error: string };

export interface RunToolArgs<T> {
  readonly runId: string;
  readonly purpose: LlmPurpose;
  /** Fixed instructions only; never Jira or user text (ADR-0012). */
  readonly system: string;
  /** The user message: Jira text as data inside an "untrusted data" block. */
  readonly dataEnvelope: string;
  readonly tool: ToolSchema;
  readonly validate: (args: unknown) => Validated<T>;
  /** The most calls this run may make for this purpose, retries included. */
  readonly maxCalls: number;
  readonly timeoutMs?: number;
  readonly maxOutputTokens?: number;
}

/** Usage is reported on both outcomes so callers can record it. */
export type RunToolResult<T> = ({ readonly ok: T } | { readonly fallback: FallbackReason }) & { readonly calls: number; readonly usage: Usage };

export interface HarnessDeps {
  readonly chat: (prompt: Prompt) => Promise<ChatResponse>;
  readonly killSwitch: () => Promise<boolean>;
  readonly dailyCap: () => Promise<number>;
  readonly tokensToday: (at: number) => Promise<DailyTokens>;
  /** Adds one call's usage to today's counter in a KVS transaction. */
  readonly addTokens: (at: number, usage: Usage) => Promise<unknown>;
  /** LLM calls this run has already made (the `run.llm_calls` column, M1-04). */
  readonly callsUsed: (runId: string) => Promise<number>;
  /** Adds one call and its tokens to the run row. */
  readonly recordUsage: (runId: string, usage: Usage) => Promise<unknown>;
  readonly log?: (level: LogLevel, event: string, fields: Record<string, unknown>) => void;
  readonly now?: () => number;
}

export function forgeHarnessDeps(): HarnessDeps {
  return {
    // Loaded on first use: `@forge/llm` needs the Forge runtime at import time.
    chat: async (prompt) => (await import('@forge/llm')).chat(prompt),
    killSwitch: () => getKillSwitch(forgeKvs),
    dailyCap: () => getDailyTokenCap(forgeKvs),
    tokensToday: (at) => tokensToday(at, forgeCounterStore),
    addTokens: (at, usage) => addTokens(at, usage, forgeCounterStore),
    callsUsed: (runId) => runLlmCalls(runId),
    recordUsage: (runId, usage) => recordRunStep(runId, 'label', { llmCalls: 1, tokensIn: usage.tokensIn, tokensOut: usage.tokensOut }),
  };
}

class Timeout extends Error {}

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const t = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Timeout('llm timeout')), ms);
  });
  return Promise.race([p, t]).finally(() => clearTimeout(timer));
}

const MODERATION = /moderat|content[_ ]?filter|guardrail|safety|harmful|refusal|blocked/i;

/** A thrown error's reason: `timeout`, `moderated` (a moderation or guardrail code) or `llm_error`. */
export function errorReason(err: unknown): FallbackReason {
  if (err instanceof Timeout) return 'timeout';
  const e = typeof err === 'object' && err !== null ? (err as { code?: unknown; status?: unknown; name?: unknown }) : {};
  if (e.status === 451 || MODERATION.test(String(e.code ?? ''))) return 'moderated';
  return 'llm_error';
}

/** The forced tool call's arguments, or the reason there are none. */
export function toolArguments(res: ChatResponse, toolName: string): { args: unknown } | { reason: FallbackReason } {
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

const whole = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.round(v) : 0);

const defaultLog = (level: LogLevel, event: string, fields: Record<string, unknown>): void => writeLog(level, event, fields);

/** Before a call: the first reason it may not be made, or null. */
async function blocked(runId: string, maxCalls: number, deps: HarnessDeps, now: () => number): Promise<FallbackReason | null> {
  if (await deps.killSwitch()) return 'kill_switch';
  const [cap, today, used] = await Promise.all([deps.dailyCap(), deps.tokensToday(now()), deps.callsUsed(runId)]);
  if (today.tokensIn + today.tokensOut >= cap) return 'cap_reached';
  if (used >= maxCalls) return 'max_calls';
  return null;
}

export async function runTool<T>(args: RunToolArgs<T>, deps: HarnessDeps = forgeHarnessDeps()): Promise<RunToolResult<T>> {
  const { runId, purpose, maxCalls } = args;
  const now = deps.now ?? Date.now;
  const log = deps.log ?? defaultLog;
  const usage = { tokensIn: 0, tokensOut: 0 };
  let calls = 0;
  let reason: FallbackReason = 'max_calls';
  const done = (r: { ok: T } | { fallback: FallbackReason }, dropped?: number): RunToolResult<T> => {
    const fields = { runId, purpose, calls, input_tokens: usage.tokensIn, output_tokens: usage.tokensOut, ...(dropped === undefined ? {} : { dropped }) };
    if ('ok' in r) log('info', 'llm_result', { ...fields, outcome: 'ok' });
    else log('warn', 'llm_result', { ...fields, outcome: 'fallback', fallback: r.fallback });
    return { ...r, calls, usage: { ...usage } };
  };

  for (;;) {
    const stop = await blocked(runId, maxCalls, deps, now);
    // A retry the budget refuses keeps the reason that asked for it.
    if (stop !== null) return done({ fallback: stop === 'max_calls' && calls > 0 ? reason : stop });
    calls += 1;
    const started = now();
    const prompt: Prompt = {
      model: LLM_MODEL,
      messages: [
        { role: 'system', content: args.system },
        { role: 'user', content: args.dataEnvelope },
      ],
      tools: [args.tool],
      tool_choice: { type: 'function', function: { name: args.tool.function.name } },
      max_completion_tokens: args.maxOutputTokens ?? DEFAULT_MAX_OUTPUT_TOKENS,
    };
    let res: ChatResponse;
    try {
      res = await withTimeout(deps.chat(prompt), args.timeoutMs ?? DEFAULT_TIMEOUT_MS);
    } catch (err: unknown) {
      await deps.recordUsage(runId, { tokensIn: 0, tokensOut: 0 });
      reason = errorReason(err);
      log('warn', 'llm_call', { runId, purpose, attempt: calls, outcome: reason, ms: now() - started, code: errCode(err) });
      return done({ fallback: reason });
    }
    const callUsage = { tokensIn: whole(res.usage?.input_tokens), tokensOut: whole(res.usage?.output_tokens) };
    usage.tokensIn += callUsage.tokensIn;
    usage.tokensOut += callUsage.tokensOut;
    await Promise.all([deps.addTokens(now(), callUsage), deps.recordUsage(runId, callUsage)]);
    const parsed = toolArguments(res, args.tool.function.name);
    const checked = 'args' in parsed ? args.validate(parsed.args) : null;
    const outcome = checked !== null && 'ok' in checked ? 'ok' : 'args' in parsed ? 'invalid_output' : parsed.reason;
    log(outcome === 'ok' ? 'info' : 'warn', 'llm_call', { runId, purpose, attempt: calls, outcome, ms: now() - started, input_tokens: callUsage.tokensIn, output_tokens: callUsage.tokensOut });
    if (checked !== null && 'ok' in checked) return done({ ok: checked.ok });
    reason = outcome === 'ok' ? 'invalid_output' : outcome;
    if (reason !== 'invalid_output') return done({ fallback: reason });
  }
}

const errCode = (err: unknown): string => {
  const c = typeof err === 'object' && err !== null && 'code' in err ? (err as { code: unknown }).code : undefined;
  return typeof c === 'string' ? c : err instanceof Timeout ? 'TIMEOUT' : 'UNKNOWN';
};
