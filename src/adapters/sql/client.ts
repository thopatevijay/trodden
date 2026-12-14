import { sql } from '@forge/sql';

/**
 * A thin typed wrapper over `sql.prepare(...).bindParams(...).execute()` (ADR-0003): one statement
 * per call, a per-call timeout, and one error type. Repository functions per table belong to the
 * tickets that use them.
 *
 * `SqlError` carries the error code and the statement text, never the bound values: values can hold
 * user data (ADR-0012, ADR-0026) and errors end up in logs.
 */
export class SqlError extends Error {
  constructor(
    /** The Forge SQL error code (e.g. `ER_DUP_ENTRY`), `TIMEOUT`, or `UNKNOWN`. */
    readonly code: string,
    /** The statement text with `?` placeholders. */
    readonly statement: string,
  ) {
    super(`SQL ${code}: ${statement.slice(0, 200)}`);
    this.name = 'SqlError';
  }
}

export type SqlValue = string | number | boolean | null;

/** The part of `@forge/sql`'s client this wrapper uses; tests pass a fake. */
export interface SqlDriver {
  prepare(query: string): { bindParams(...args: SqlValue[]): { execute(): Promise<{ rows: unknown }> } };
}

export interface ClientOptions {
  /** Per-call timeout. Default 10 s, well inside a 25 s resolver. */
  readonly timeoutMs?: number;
  readonly driver?: SqlDriver;
}

export const DEFAULT_SQL_TIMEOUT_MS = 10_000;

/**
 * A `LIMIT` clause. Forge SQL rejects a bound placeholder for the LIMIT count with ER_WRONG_ARGUMENTS (seen live
 * on the dev site, 2026-12-14, BL-01 7687749739), so the row count is inlined, never bound. It is
 * validated as a whole number in 1…max first, so nothing but digits can ever reach the statement.
 */
export function sqlLimit(n: number, max: number): string {
  if (!Number.isSafeInteger(n) || n < 1 || n > max) throw new RangeError(`LIMIT must be a whole number in 1…${max}, got ${n}`);
  return `LIMIT ${n}`;
}

const str = (v: unknown): string | null => (typeof v === 'string' && v !== '' ? v : null);
const rec = (v: unknown): Record<string, unknown> | null => (typeof v === 'object' && v !== null ? (v as Record<string, unknown>) : null);

/**
 * The error code. Forge SQL throws `ForgeSQLAPIError` with a generic `code` (`SQL_EXECUTION_ERROR`)
 * and the MySQL code in `context.debug.code` (recorded: fixtures/sql/M2-08-duplicate-key-error.json),
 * so the MySQL code wins when present: a UNIQUE collision is `ER_DUP_ENTRY`.
 */
export function codeOf(err: unknown): string {
  const e = rec(err);
  return str(rec(rec(e?.context)?.debug)?.code) ?? str(e?.code) ?? 'UNKNOWN';
}

async function run(statement: string, params: readonly SqlValue[], options: ClientOptions): Promise<unknown> {
  const driver: SqlDriver = options.driver ?? sql;
  const ms = options.timeoutMs ?? DEFAULT_SQL_TIMEOUT_MS;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new SqlError('TIMEOUT', statement)), ms);
  });
  try {
    const call = driver.prepare(statement).bindParams(...params).execute();
    const result = await Promise.race([call, timeout]);
    return result.rows;
  } catch (err: unknown) {
    throw err instanceof SqlError ? err : new SqlError(codeOf(err), statement);
  } finally {
    clearTimeout(timer);
  }
}

/** Rows of a SELECT, typed by the caller. */
export async function query<T>(statement: string, params: readonly SqlValue[] = [], options: ClientOptions = {}): Promise<T[]> {
  const rows = await run(statement, params, options);
  return Array.isArray(rows) ? (rows as T[]) : [];
}

/** An INSERT, UPDATE or DELETE; returns the affected row count (0 when a guarded write did nothing). */
export async function execute(statement: string, params: readonly SqlValue[] = [], options: ClientOptions = {}): Promise<{ affectedRows: number }> {
  const rows = await run(statement, params, options);
  const affected = typeof rows === 'object' && rows !== null && 'affectedRows' in rows ? Number(rows.affectedRows) : 0;
  return { affectedRows: affected };
}
