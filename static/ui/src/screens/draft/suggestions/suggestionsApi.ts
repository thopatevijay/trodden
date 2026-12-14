import type { NotFound } from '../../../api';

/**
 * Comment suggestions (M3-08): the shapes `suggestions.list`, `suggestions.decide` and
 * `suggestions.setting` return (src/handlers/resolvers/suggestions.ts). Labels and quotes are untrusted
 * text: always rendered as text, never as HTML (ADR-0012).
 */
export type SuggestionsState = 'off' | 'pending' | 'ready' | 'unavailable';
export type ItemDecision = 'pending' | 'accepted' | 'rejected';
export type DecideAction = 'accept' | 'reject' | 'undo';

export interface SourceView {
  readonly issueId: string;
  /** null: this viewer can't see the issue ("not found" for that source). */
  readonly issueKey: string | null;
}

export interface ItemView {
  readonly idx: number;
  readonly label: string;
  readonly afterStepKey: string;
  readonly afterStep: string;
  readonly k: number;
  readonly quote: string | null;
  readonly sources: readonly SourceView[];
  readonly decision: ItemDecision;
}

export interface SuggestionsView {
  readonly ok: true;
  readonly runId: string;
  readonly on: boolean;
  readonly state: SuggestionsState;
  readonly reason: string | null;
  readonly sampled: number;
  readonly canDecide: boolean;
  readonly items: readonly ItemView[];
}

export type DecideBad = { readonly ok: false; readonly error: 'bad_request'; readonly reason: string };
export type SettingView = { readonly ok: true; readonly on: boolean; readonly canChange: boolean };

export interface SuggestionsApi {
  list(runId: string): Promise<SuggestionsView | NotFound>;
  /** One item per call: there is no bulk decision. */
  decide(runId: string, idx: number, action: DecideAction): Promise<SuggestionsView | DecideBad | NotFound>;
  setting(runId: string, on?: boolean): Promise<SettingView | DecideBad | NotFound>;
}

export const isView = (r: unknown): r is SuggestionsView => typeof r === 'object' && r !== null && 'items' in r && (r as { ok?: unknown }).ok === true;
