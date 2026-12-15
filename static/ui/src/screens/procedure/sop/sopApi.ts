/** Response shapes of the `sop.*` resolvers (src/handlers/resolvers/sop.ts, M3-01). */
import type { NotFound } from '../../../api';

export type SopOp = 'eq' | 'neq' | 'lt' | 'lte' | 'gt' | 'gte' | 'in';

export interface SopCondition {
  fieldId: string;
  op: SopOp;
  value: number | string | string[];
}

export type SopMapping = { kind: 'step'; stepKey: string } | { kind: 'activity'; activityId: string; when?: SopCondition } | { kind: 'none' };

export interface Count {
  k: number;
  n: number;
}

export type SopStatus =
  | { ok: true; state: 'none' }
  | { ok: true; state: 'mapping' | 'mapped'; rev: number; sentences: number; source: 'llm' | 'fallback' | null; reason: string | null };

export interface SentenceView {
  idx: number;
  /** The owner's SOP text: untrusted, rendered as plain text only. */
  text: string;
  proposal: SopMapping | null;
  proposalSource: 'llm' | 'fallback' | null;
  decision: 'confirm' | 'reject' | 'manual' | null;
  mapping: SopMapping | null;
  count: Count | null;
}

export interface StepRef {
  key: string;
  activityId: string;
  label: string | null;
  support: { n: number; N: number };
}

export interface Gaps {
  practisedNotWritten: StepRef[];
  writtenNeverPractised: { idx: number; n: number }[];
  couldntMatch: number[];
  agrees: ({ idx: number } & Count)[];
  pending: number[];
}

export interface SopView {
  ok: true;
  state: 'none' | 'mapping' | 'mapped';
  rev: number | null;
  basis: { versionN: number | null; countsAvailable: boolean } | null;
  sentences: SentenceView[];
  gaps: Gaps | null;
  steps: StepRef[];
  allowed: { activities: { id: string; name: string }[]; fields: { id: string; name: string }[]; ops: string[] };
  canDecide: boolean;
}

export type SopBadRequest = { ok: false; error: 'bad_request'; reason: string };

export type Decision = { action: 'confirm' } | { action: 'reject' } | { action: 'manual'; mapping: SopMapping };

export interface SopApi {
  status(procedureId: string): Promise<SopStatus | NotFound>;
  get(procedureId: string): Promise<SopView | NotFound>;
  save(procedureId: string, text: string): Promise<SopStatus | SopBadRequest | NotFound>;
  /** One sentence per call: there is no bulk decision. */
  decide(procedureId: string, rev: number, sentence: number, decision: Decision): Promise<SopView | SopBadRequest | NotFound>;
  clear(procedureId: string): Promise<{ ok: true } | NotFound>;
}
