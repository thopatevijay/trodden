import { randomUUID } from 'node:crypto';
import type { StoredSuggestion, SuggestionSource } from '../../domain/suggestions';
import { execute, query, type ClientOptions } from './client';

/**
 * Comment suggestions storage (M3-08, ADR-0004, ADR-0026). One statement per call:
 * - `run_suggestion`: written once per run (PK `run_id`, `INSERT IGNORE`), beside the write-once
 *   `run_result`, like `run_label`. IDs and offsets only, never comment text.
 * - `suggestion_decision`: append-only, one item per row; the latest per item wins (derived here).
 *   Only an accept carries text, the ≤ 280-character quote, with its source IDs.
 */

export const SUGGESTION_SQL = {
  insertRun: 'INSERT IGNORE INTO run_suggestion (run_id, suggestions_json, outcome, sampled, created_at) VALUES (?, ?, ?, ?, ?)',
  selectRun: 'SELECT suggestions_json, outcome, sampled, created_at FROM run_suggestion WHERE run_id = ?',
  insertDecision:
    'INSERT IGNORE INTO suggestion_decision (id, idem_key, run_id, item_idx, action, quote, sources_json, decided_by, role, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
  decisions: 'SELECT item_idx, action, quote, sources_json, role, created_at FROM suggestion_decision WHERE run_id = ? ORDER BY created_at, id',
} as const;

export const SUGGEST_PROMPT_TAG = 'comments-v2';

/** What `run_suggestion.suggestions_json` holds. */
export interface RunSuggestionsJson {
  readonly version: 1;
  readonly prompt: typeof SUGGEST_PROMPT_TAG;
  readonly suggestions: readonly StoredSuggestion[];
}

export interface RunSuggestions {
  readonly suggestions: readonly StoredSuggestion[];
  /** `llm`, or `fallback:<reason>` (no suggestions). */
  readonly outcome: string;
  /** Cases whose comments were read (the "of n sampled"). */
  readonly sampled: number;
  readonly at: number;
}

export type SuggestionAction = 'accept' | 'reject' | 'undo';

export interface SuggestionDecision {
  readonly idx: number;
  readonly action: SuggestionAction;
  readonly quote: string | null;
  readonly sources: readonly SuggestionSource[] | null;
  readonly role: 'owner' | 'admin';
  readonly at: number;
}

export interface NewSuggestionDecision {
  readonly idx: number;
  readonly action: SuggestionAction;
  readonly quote: string | null;
  readonly sources: readonly SuggestionSource[] | null;
  readonly decidedBy: string;
  readonly role: 'owner' | 'admin';
  readonly at: number;
  readonly idemKey: string;
}

const json = <T>(v: unknown): T => (typeof v === 'string' ? (JSON.parse(v) as T) : (v as T));

/** Writes a run's suggestions once; false when they already exist (a redelivered event). */
export async function writeRunSuggestions(runId: string, r: Omit<RunSuggestions, 'at'>, at: number, o: ClientOptions = {}): Promise<boolean> {
  const body: RunSuggestionsJson = { version: 1, prompt: SUGGEST_PROMPT_TAG, suggestions: r.suggestions };
  return (await execute(SUGGESTION_SQL.insertRun, [runId, JSON.stringify(body), r.outcome.slice(0, 48), r.sampled, at], o)).affectedRows > 0;
}

export async function readRunSuggestions(runId: string, o: ClientOptions = {}): Promise<RunSuggestions | null> {
  const [row] = await query<{ suggestions_json: unknown; outcome: unknown; sampled: unknown; created_at: unknown }>(SUGGESTION_SQL.selectRun, [runId], o);
  if (row === undefined) return null;
  const body = json<Partial<RunSuggestionsJson>>(row.suggestions_json);
  return { suggestions: Array.isArray(body.suggestions) ? body.suggestions : [], outcome: String(row.outcome), sampled: Number(row.sampled), at: Number(row.created_at) };
}

export async function appendSuggestionDecision(runId: string, d: NewSuggestionDecision, o: ClientOptions = {}, newId: () => string = randomUUID): Promise<'inserted' | 'duplicate'> {
  const params = [newId(), d.idemKey, runId, d.idx, d.action, d.quote, d.sources === null ? null : JSON.stringify(d.sources), d.decidedBy, d.role, d.at];
  return (await execute(SUGGESTION_SQL.insertDecision, params, o)).affectedRows > 0 ? 'inserted' : 'duplicate';
}

/** The latest decision per item (later created_at wins; ties by id order). */
export async function latestSuggestionDecisions(runId: string, o: ClientOptions = {}): Promise<Map<number, SuggestionDecision>> {
  const out = new Map<number, SuggestionDecision>();
  const rows = await query<{ item_idx: unknown; action: unknown; quote: unknown; sources_json: unknown; role: unknown; created_at: unknown }>(SUGGESTION_SQL.decisions, [runId], o);
  for (const r of rows) {
    out.set(Number(r.item_idx), {
      idx: Number(r.item_idx),
      action: String(r.action) as SuggestionAction,
      quote: typeof r.quote === 'string' ? r.quote : null,
      sources: r.sources_json === null || r.sources_json === undefined ? null : json<SuggestionSource[]>(r.sources_json),
      role: String(r.role) as 'owner' | 'admin',
      at: Number(r.created_at),
    });
  }
  return out;
}
