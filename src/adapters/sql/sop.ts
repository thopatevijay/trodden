import { randomUUID } from 'node:crypto';
import type { ProcedureId } from '../../domain/ids';
import type { Sentence, SopMapping } from '../../domain/sop';
import { execute, query, SqlError, type ClientOptions } from './client';

/**
 * SOP rows (M3-01, ADR-0004, ADR-0022, ADR-0026). One statement per call, no transactions:
 * - a revision is one guarded `INSERT … SELECT COALESCE(MAX(rev), 0) + 1 … HAVING MAX = base`, the
 *   M2-08 pattern recorded on Forge SQL; UNIQUE (procedure_id, rev) backstops a race;
 * - proposals are written once per sentence (`INSERT IGNORE` on UNIQUE (procedure_id, rev, sentence_idx));
 * - decisions are appended (UNIQUE idem_key); the latest per sentence wins, by query.
 * Earlier revisions (and their proposals and decisions) are deleted when a new one lands: "kept until
 * replaced", the one delete path ADR-0026 allows; `clearSop` removes all of a procedure's SOP rows.
 */

export const SOP_SQL = {
  insertRev:
    'INSERT INTO sop (id, procedure_id, rev, text_body, sentences_json, created_by, created_at) SELECT ?, ?, COALESCE(MAX(rev), 0) + 1, ?, ?, ?, ? FROM sop WHERE procedure_id = ? HAVING COALESCE(MAX(rev), 0) = ?',
  maxRev: 'SELECT MAX(rev) AS rev FROM sop WHERE procedure_id = ?',
  latest: 'SELECT rev, sentences_json, created_at FROM sop WHERE procedure_id = ? ORDER BY rev DESC LIMIT 1',
  deleteOldSop: 'DELETE FROM sop WHERE procedure_id = ? AND rev < ?',
  deleteOldMappings: 'DELETE FROM sop_mapping WHERE procedure_id = ? AND rev < ?',
  deleteOldDecisions: 'DELETE FROM sop_decision WHERE procedure_id = ? AND rev < ?',
  clearSop: 'DELETE FROM sop WHERE procedure_id = ?',
  clearMappings: 'DELETE FROM sop_mapping WHERE procedure_id = ?',
  clearDecisions: 'DELETE FROM sop_decision WHERE procedure_id = ?',
  /** `VALUES` rows are appended per call (one statement for every sentence). */
  insertMappingsPrefix: 'INSERT IGNORE INTO sop_mapping (id, procedure_id, rev, sentence_idx, mapping_json, source, reason, created_at) VALUES ',
  mappings: 'SELECT sentence_idx, mapping_json, source, reason FROM sop_mapping WHERE procedure_id = ? AND rev = ? ORDER BY sentence_idx',
  insertDecision:
    'INSERT IGNORE INTO sop_decision (id, idem_key, procedure_id, rev, sentence_idx, action, mapping_json, decided_by, role, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
  decisions: 'SELECT sentence_idx, action, mapping_json, role, created_at, id FROM sop_decision WHERE procedure_id = ? AND rev = ? ORDER BY created_at, id',
} as const;

type Raw = Record<string, unknown>;
const json = <T>(v: unknown): T => (typeof v === 'string' ? JSON.parse(v) : v) as T;

export interface SopRev {
  readonly rev: number;
  readonly sentences: readonly Sentence[];
  readonly createdAt: number;
}

/** The current revision (the only one served), or null. */
export async function latestSop(procedureId: ProcedureId, o: ClientOptions = {}): Promise<SopRev | null> {
  const [r] = await query<Raw>(SOP_SQL.latest, [procedureId], o);
  return r === undefined ? null : { rev: Number(r.rev), sentences: json<Sentence[]>(r.sentences_json), createdAt: Number(r.created_at) };
}

export type SaveResult = { readonly ok: true; readonly rev: number } | { readonly ok: false; readonly error: 'STALE' };

/**
 * Adds revision base + 1 (one statement), then deletes the older revisions. `STALE` when another save
 * landed first (zero rows, or the UNIQUE key on a race): the caller re-reads and retries once.
 */
export async function saveSop(procedureId: ProcedureId, text: string, sentences: readonly Sentence[], createdBy: string, at: number, o: ClientOptions = {}, newId: () => string = randomUUID): Promise<SaveResult> {
  const [m] = await query<Raw>(SOP_SQL.maxRev, [procedureId], o);
  const base = m === undefined || m.rev === null || m.rev === undefined ? 0 : Number(m.rev);
  try {
    const { affectedRows } = await execute(SOP_SQL.insertRev, [newId(), procedureId, text, JSON.stringify(sentences), createdBy, at, procedureId, base], o);
    if (affectedRows !== 1) return { ok: false, error: 'STALE' };
  } catch (err: unknown) {
    if (err instanceof SqlError && err.code === 'ER_DUP_ENTRY') return { ok: false, error: 'STALE' };
    throw err;
  }
  const rev = base + 1;
  for (const q of [SOP_SQL.deleteOldDecisions, SOP_SQL.deleteOldMappings, SOP_SQL.deleteOldSop]) await execute(q, [procedureId, rev], o);
  return { ok: true, rev };
}

/** Removes the procedure's SOP: every revision, proposal and decision. */
export async function clearSop(procedureId: ProcedureId, o: ClientOptions = {}): Promise<void> {
  for (const q of [SOP_SQL.clearDecisions, SOP_SQL.clearMappings, SOP_SQL.clearSop]) await execute(q, [procedureId], o);
}

export type MappingSource = 'llm' | 'fallback';

export interface Proposal {
  readonly idx: number;
  readonly mapping: SopMapping;
  readonly source: MappingSource;
  /** The fallback reason (kill_switch, cap_reached, …), or null. */
  readonly reason: string | null;
}

/** Writes every sentence's proposal once, in one statement; a repeat delivery inserts nothing. */
export async function writeProposals(procedureId: ProcedureId, rev: number, mappings: readonly SopMapping[], source: MappingSource, reason: string | null, at: number, o: ClientOptions = {}): Promise<number> {
  if (mappings.length === 0) return 0;
  const rows = mappings.map(() => '(?, ?, ?, ?, ?, ?, ?, ?)').join(', ');
  const params = mappings.flatMap((m, idx) => [`${procedureId}:${rev}:${idx}`, procedureId, rev, idx, JSON.stringify(m), source, reason, at]);
  return (await execute(`${SOP_SQL.insertMappingsPrefix}${rows}`, params, o)).affectedRows;
}

export async function proposals(procedureId: ProcedureId, rev: number, o: ClientOptions = {}): Promise<Proposal[]> {
  return (await query<Raw>(SOP_SQL.mappings, [procedureId, rev], o)).map((r) => ({
    idx: Number(r.sentence_idx),
    mapping: json<SopMapping>(r.mapping_json),
    source: String(r.source) as MappingSource,
    reason: typeof r.reason === 'string' ? r.reason : null,
  }));
}

export type DecisionAction = 'confirm' | 'reject' | 'manual';

export interface Decision {
  readonly idx: number;
  readonly action: DecisionAction;
  /** The confirmed or manual mapping; null for a rejection. */
  readonly mapping: SopMapping | null;
  readonly role: 'owner' | 'admin';
  readonly at: number;
}

export interface NewDecision extends Decision {
  readonly idemKey: string;
  readonly decidedBy: string;
}

/** Appends one decision; `duplicate` when the same request was already recorded. */
export async function appendDecision(procedureId: ProcedureId, rev: number, d: NewDecision, o: ClientOptions = {}, newId: () => string = randomUUID): Promise<'inserted' | 'duplicate'> {
  const params = [newId(), d.idemKey, procedureId, rev, d.idx, d.action, d.mapping === null ? null : JSON.stringify(d.mapping), d.decidedBy, d.role, d.at];
  return (await execute(SOP_SQL.insertDecision, params, o)).affectedRows > 0 ? 'inserted' : 'duplicate';
}

/** The latest decision per sentence (later created_at wins; ties by id order). */
export async function latestDecisions(procedureId: ProcedureId, rev: number, o: ClientOptions = {}): Promise<Map<number, Decision>> {
  const out = new Map<number, Decision>();
  for (const r of await query<Raw>(SOP_SQL.decisions, [procedureId, rev], o)) {
    out.set(Number(r.sentence_idx), {
      idx: Number(r.sentence_idx),
      action: String(r.action) as DecisionAction,
      mapping: r.mapping_json === null || r.mapping_json === undefined ? null : json<SopMapping>(r.mapping_json),
      role: String(r.role) as 'owner' | 'admin',
      at: Number(r.created_at),
    });
  }
  return out;
}
