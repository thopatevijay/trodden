import { randomUUID } from 'node:crypto';
import type { DriftDecisions } from '../../domain/conformance';
import type { ProcedureId } from '../../domain/ids';
import { execute, query, SqlError, type ClientOptions } from './client';

/**
 * Drift alerts and their decisions (ADR-0004, ADR-0006, M3-04). Append-only: an alert is one guarded
 * `INSERT … SELECT … WHERE NOT EXISTS (an open alert for the procedure, version and key)`, backed by
 * UNIQUE (procedure_id, version_n, deviation_key, window_end). A decision is one row in
 * `drift_alert_resolution` (UNIQUE alert_id); "open" means "has no resolution row", derived by query.
 * Nothing here updates or deletes a row.
 */

const OPEN = 'NOT EXISTS (SELECT 1 FROM drift_alert_resolution r WHERE r.alert_id = a.id)';

export const SQL = {
  insertAlert: `INSERT INTO drift_alert (id, procedure_id, version_n, deviation_key, window_end, k, window_n, created_at) SELECT ?, ?, ?, ?, ?, ?, ?, ? FROM DUAL WHERE NOT EXISTS (SELECT 1 FROM drift_alert a WHERE a.procedure_id = ? AND a.version_n = ? AND a.deviation_key = ? AND ${OPEN})`,
  open: `SELECT a.id, a.deviation_key, a.window_end, a.k, a.window_n, a.created_at FROM drift_alert a WHERE a.procedure_id = ? AND a.version_n = ? AND ${OPEN} ORDER BY a.created_at, a.id LIMIT 100`,
  alert: 'SELECT a.id, a.procedure_id, a.version_n, a.deviation_key, a.window_end, a.k, a.window_n, a.created_at, r.resolution FROM drift_alert a LEFT JOIN drift_alert_resolution r ON r.alert_id = a.id WHERE a.id = ? AND a.procedure_id = ?',
  /** The version's decided alerts, newest decision first. */
  resolved:
    'SELECT a.id, a.deviation_key, r.resolution, r.role, r.created_at, r.run_id FROM drift_alert a JOIN drift_alert_resolution r ON r.alert_id = a.id WHERE a.procedure_id = ? AND a.version_n = ? ORDER BY r.created_at DESC LIMIT 20',
  resolutions: 'SELECT deviation_key, resolution, created_at FROM drift_alert_resolution WHERE procedure_id = ? AND version_n = ? ORDER BY created_at LIMIT 1000',
  resolve:
    'INSERT INTO drift_alert_resolution (id, alert_id, procedure_id, version_n, deviation_key, resolution, role, resolved_by, note, run_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
  /** Open alerts on each live procedure's newest version, for the badge. */
  openCounts: `SELECT a.procedure_id, p.project_id, p.issue_type_id, a.version_n, COUNT(*) AS c FROM drift_alert a JOIN work_procedure p ON p.id = a.procedure_id WHERE p.retired_at IS NULL AND a.version_n = (SELECT MAX(v.n) FROM version v WHERE v.procedure_id = a.procedure_id) AND ${OPEN} GROUP BY a.procedure_id, p.project_id, p.issue_type_id, a.version_n ORDER BY a.procedure_id LIMIT 1000`,
} as const;

export type Resolution = 'reconfirmed' | 'revised' | 'exception';
export type DeciderRole = 'owner' | 'admin';
export const NOTE_MAX = 280;

export interface NewAlert {
  readonly procedureId: ProcedureId;
  readonly versionN: number;
  readonly deviationKey: string;
  readonly windowEnd: number;
  readonly k: number;
  readonly windowN: number;
  readonly createdAt: number;
}

export type Write = 'inserted' | 'duplicate';

const isDuplicate = (err: unknown): boolean => err instanceof SqlError && err.code === 'ER_DUP_ENTRY';

/** Opens an alert unless one is already open for the key: one statement, the UNIQUE key backstops a race. */
export async function insertAlert(a: NewAlert, client: ClientOptions = {}, newId: () => string = randomUUID): Promise<Write> {
  const params = [newId(), a.procedureId, a.versionN, a.deviationKey, a.windowEnd, a.k, a.windowN, a.createdAt, a.procedureId, a.versionN, a.deviationKey];
  try {
    return (await execute(SQL.insertAlert, params, client)).affectedRows === 1 ? 'inserted' : 'duplicate';
  } catch (err: unknown) {
    if (isDuplicate(err)) return 'duplicate';
    throw err;
  }
}

export interface AlertRow {
  readonly id: string;
  readonly deviationKey: string;
  readonly windowEnd: number;
  readonly k: number;
  readonly windowN: number;
  readonly createdAt: number;
}

type Raw = Record<string, unknown>;
const toAlert = (r: Raw): AlertRow => ({ id: String(r.id), deviationKey: String(r.deviation_key), windowEnd: Number(r.window_end), k: Number(r.k), windowN: Number(r.window_n), createdAt: Number(r.created_at) });

/** Open alerts of a version, oldest first. */
export async function openAlerts(procedureId: ProcedureId, versionN: number, client: ClientOptions = {}): Promise<AlertRow[]> {
  return (await query<Raw>(SQL.open, [procedureId, versionN], client)).map(toAlert);
}

export interface FoundAlert extends AlertRow {
  readonly versionN: number;
  readonly resolution: Resolution | null;
}

export interface ResolvedAlertRow {
  readonly id: string;
  readonly deviationKey: string;
  readonly resolution: Resolution;
  readonly role: DeciderRole;
  readonly at: number;
  readonly runId: string | null;
}

/** The version's decided alerts (at most 20), newest first: the outcome lines. Deciders as roles only. */
export async function resolvedAlerts(procedureId: ProcedureId, versionN: number, client: ClientOptions = {}): Promise<ResolvedAlertRow[]> {
  return (await query<Raw>(SQL.resolved, [procedureId, versionN], client)).map((r) => ({
    id: String(r.id),
    deviationKey: String(r.deviation_key),
    resolution: String(r.resolution) as Resolution,
    role: String(r.role) as DeciderRole,
    at: Number(r.created_at),
    runId: typeof r.run_id === 'string' ? r.run_id : null,
  }));
}

/** One alert, only inside `procedureId` (already scoped to the context project by the caller). */
export async function findAlert(alertId: string, procedureId: ProcedureId, client: ClientOptions = {}): Promise<FoundAlert | null> {
  const [r] = await query<Raw>(SQL.alert, [alertId, procedureId], client);
  return r === undefined ? null : { ...toAlert(r), versionN: Number(r.version_n), resolution: typeof r.resolution === 'string' ? (r.resolution as Resolution) : null };
}

/** The decisions so far on a version: each key's latest reconfirm or revise time, and its exceptions. */
export async function decisionsFor(procedureId: ProcedureId, versionN: number, client: ClientOptions = {}): Promise<DriftDecisions> {
  const restartAt: Record<string, number> = {};
  const exceptions = new Set<string>();
  for (const r of await query<Raw>(SQL.resolutions, [procedureId, versionN], client)) {
    const key = String(r.deviation_key);
    if (r.resolution === 'exception') exceptions.add(key);
    else restartAt[key] = Math.max(restartAt[key] ?? 0, Number(r.created_at));
  }
  return { restartAt, exceptions };
}

export interface NewResolution {
  readonly alert: Pick<FoundAlert, 'id' | 'deviationKey' | 'versionN'>;
  readonly procedureId: ProcedureId;
  readonly resolution: Resolution;
  readonly role: DeciderRole;
  readonly resolvedBy: string;
  /** Untrusted plain text (ADR-0012), ≤ 280 characters, exceptions only. */
  readonly note: string | null;
  readonly runId: string | null;
  readonly at: number;
}

/** Records a decision; `duplicate` when the alert was already decided (someone else was first). */
export async function resolveAlert(d: NewResolution, client: ClientOptions = {}, newId: () => string = randomUUID): Promise<Write> {
  const params = [newId(), d.alert.id, d.procedureId, d.alert.versionN, d.alert.deviationKey, d.resolution, d.role, d.resolvedBy, d.note, d.runId, d.at];
  try {
    await execute(SQL.resolve, params, client);
    return 'inserted';
  } catch (err: unknown) {
    if (isDuplicate(err)) return 'duplicate';
    throw err;
  }
}

export interface OpenCount {
  readonly procedureId: ProcedureId;
  readonly projectId: string;
  readonly issueTypeId: string;
  readonly versionN: number;
  readonly open: number;
}

/** Open alerts per live procedure on its newest version, across the site (the badge filters by BROWSE). */
export async function openCounts(client: ClientOptions = {}): Promise<OpenCount[]> {
  return (await query<Raw>(SQL.openCounts, [], client)).map((r) => ({ procedureId: String(r.procedure_id) as ProcedureId, projectId: String(r.project_id), issueTypeId: String(r.issue_type_id), versionN: Number(r.version_n), open: Number(r.c) }));
}
