/**
 * The one logger (ADR-0015): one JSON line per event, written to the Forge log. Fields pass an
 * allow-list, and each value must have the shape its field allows, so issue text, status names,
 * comments, SOP text, emails, tokens and request bodies never reach a log (ADR-0012, ADR-0026).
 * Account IDs are not on the list. This is the only module in `src/` that touches `console`.
 */

export type LogLevel = 'info' | 'warn' | 'error';

/** A sink for finished lines; modules inject one (`log?: LogSink`) so tests can capture lines. */
export type LogSink = (line: string) => void;

/** IDs, codes and enum values: no spaces, so no prose fits. */
const TOKEN = /^[A-Za-z0-9_.:-]{1,128}$/;
const token = (v: unknown): v is string => typeof v === 'string' && TOKEN.test(v);
const count = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const flag = (v: unknown): v is boolean => typeof v === 'boolean';
const tokens = (v: unknown): v is string[] => Array.isArray(v) && v.length <= 64 && v.every(token);
/** A Jira request path template: lower-case segments and `{id}` placeholders only, so no ID or prose fits. */
const PATH_TEMPLATE = /^(\/([a-z]+|3|\{id\})){1,12}$/;
const pathTemplate = (v: unknown): v is string => typeof v === 'string' && PATH_TEMPLATE.test(v);

/** Field → the shape its value must have. Anything else is dropped. */
const ALLOWED = {
  runId: token,
  procedureId: token,
  step: token,
  code: token,
  outcome: token,
  state: token,
  check: token,
  trigger: token,
  // The module a line comes from, e.g. 'migrationRunner' on every migration line (M2-GATE owner decision).
  component: token,
  // Migration failures (ADR-0023, 2026-12-19): the step's ID and the Forge SQL / database error codes, never message text.
  migration: token,
  sqlCode: token,
  dbCode: token,
  version: token,
  labelSource: token,
  // LLM harness (M2-06): purpose, fallback reason and token counts; never prompt or response text.
  purpose: token,
  fallback: token,
  input_tokens: count,
  output_tokens: count,
  calls: count,
  dropped: count,
  merges: count,
  // Sample workspace (M2-04): Jira IDs and object kinds only.
  projectId: token,
  kind: token,
  objectId: token,
  // A failed sample step (ADR-0021, 2026-12-22): the path template, the keys of Jira's `errors` object
  // (field IDs), the target status ID and the missing permission slugs. Never Jira's message text.
  jiraPath: pathTemplate,
  errorKeys: tokens,
  statusId: token,
  missing: tokens,
  // Conformance (M3-03): IDs, the verdict and counts; deviation keys stay in SQL.
  issueId: token,
  deviationKey: token,
  alertId: token,
  resolution: token,
  verdict: token,
  sweep: token,
  versionN: count,
  deviations: count,
  unknown: count,
  procedures: count,
  swept: count,
  enqueued: count,
  // Reconciler watermark (ADR-0020 design response to M3-11): unchecked resolutions no longer pinned.
  abandoned: count,
  // Agent reads (M2-09): `evt` is the key M2-10's trajectory scorer reads; the surface is an enum (versionN above).
  evt: token,
  surface: token,
  // Comment suggestions (M3-08): counts only; comment text never reaches a log line.
  suggestions: count,
  sampled: count,
  comments: count,
  // MCP tools (M2-11): the action key of the tool called.
  tool: token,
  ms: count,
  cases: count,
  steps: count,
  count: count,
  deleted: count,
  batches: count,
  reported: count,
  erased: count,
  jiraCalls: count,
  attempt: count,
  delaySec: count,
  done: flag,
  existing: flag,
  applied: tokens,
  // Jira points (M3-11, ADR-0020): one `jira_call` line per outbound call; counts and enums only.
  flow: token,
  endpoint: token,
  httpStatus: count,
  objects: count,
  users: count,
  authors: count,
  points: count,
  pointsAuthors: count,
  pointsSource: token,
  pointsHeader: flag,
  burstRemaining: count,
  burstQuota: count,
  // Every policy in `ratelimit-policy` / `ratelimit` (BL-01 7723258913): the non-burst one's counts and name.
  pointsPolicy: token,
  pointsQuota: count,
  pointsRemaining: count,
  pointsWindowSec: count,
  // Latency SLOs (M3-11): discovery wall time (run created → drafted) and resolve → verdict.
  wallMs: count,
  lagMs: count,
  // Teamwork Graph publication (M3-06): IDs, enum labels and counts only.
  versionId: token,
  status: token,
  action: token,
  versions: count,
  relisted: count,
  // Teamwork Graph access signal (ADR-0034): signals read, versions skipped, failed signal writes.
  signalled: count,
  skipped: count,
  signalWriteFailed: count,
} as const satisfies Record<string, (v: unknown) => boolean>;

export type LogField = keyof typeof ALLOWED;
export type LogFields = Readonly<Partial<Record<LogField, unknown>>> & Readonly<Record<string, unknown>>;

/** The allowed part of `fields`; values of the wrong shape are dropped too. */
export function allowed(fields: Readonly<Record<string, unknown>>): Partial<Record<LogField, unknown>> {
  const out: Partial<Record<LogField, unknown>> = {};
  for (const key of Object.keys(ALLOWED) as LogField[]) {
    const value = fields[key];
    if (value !== undefined && ALLOWED[key](value)) out[key] = value;
  }
  return out;
}

/** One finished JSON line: `{ ts, level, event, ...allowed fields }`. */
export function logLine(level: LogLevel, event: string, fields: LogFields = {}, now: () => number = Date.now): string {
  return JSON.stringify({ ts: new Date(now()).toISOString(), level, event: token(event) ? event : 'invalid_event', ...allowed(fields) });
}

function levelOf(line: string): LogLevel {
  try {
    const parsed: unknown = JSON.parse(line);
    const level = typeof parsed === 'object' && parsed !== null && 'level' in parsed ? parsed.level : undefined;
    return level === 'warn' || level === 'error' ? level : 'info';
  } catch {
    return 'info';
  }
}

/** The default sink: the Forge log, at the line's level. */
export const consoleSink: LogSink = (line) => {
  const level = levelOf(line);
  if (level === 'error') console.error(line);
  else if (level === 'warn') console.warn(line);
  else console.log(line);
};

/** Writes one allow-listed line. */
export function log(level: LogLevel, event: string, fields: LogFields = {}, sink: LogSink = consoleSink): void {
  sink(logLine(level, event, fields));
}

export interface RunLogger {
  info(event: string, fields?: LogFields): void;
  warn(event: string, fields?: LogFields): void;
  error(event: string, fields?: LogFields): void;
}

/** A logger bound to a run: every line carries `runId` (and `procedureId` once known). */
export function withRunLog(runId: string, sink: LogSink = consoleSink, bound: LogFields = {}): RunLogger {
  const write = (level: LogLevel) => (event: string, fields: LogFields = {}) => log(level, event, { ...fields, ...bound, runId }, sink);
  return { info: write('info'), warn: write('warn'), error: write('error') };
}
