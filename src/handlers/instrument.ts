import { consoleSink, log, type LogSink } from '../adapters/log';
import { GUARD, type GuardedResolver } from './guard';

/**
 * Wraps a guarded resolver with start / done (`ms`) / failure (`code`) log lines (M1-04, ADR-0015),
 * keeping its guard marker. Logs the resolver key and the `runId` (the payload's when it is a UUID, so
 * `discovery.status` polls can be filtered by run; else the result's); never any other payload field
 * or the result.
 */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The payload's `runId` only when it is a UUID (our run IDs are `randomUUID()`); untrusted text is never logged. */
function payloadRunId(payload: unknown): string | undefined {
  const v = typeof payload === 'object' && payload !== null && 'runId' in payload ? payload.runId : undefined;
  return typeof v === 'string' && UUID.test(v) ? v : undefined;
}

export function instrumented<R>(key: string, fn: GuardedResolver<R>, sink: LogSink = consoleSink, now: () => number = Date.now): GuardedResolver<R> {
  const run = async (req: Parameters<GuardedResolver<R>>[0]) => {
    const started = now();
    const asked = payloadRunId(req.payload);
    log('info', 'resolver_start', { step: key, runId: asked }, sink);
    try {
      const result = await fn(req);
      const runId = typeof result === 'object' && result !== null && 'runId' in result ? result.runId : asked;
      const outcome = typeof result === 'object' && result !== null && 'error' in result ? result.error : 'ok';
      log('info', 'resolver_done', { step: key, ms: now() - started, outcome, runId }, sink);
      return result;
    } catch (err: unknown) {
      log('error', 'resolver_failed', { step: key, ms: now() - started, code: err instanceof Error ? err.name : 'unknown', runId: asked }, sink);
      throw err;
    }
  };
  return Object.assign(run, { [GUARD]: fn[GUARD] });
}

/** Instruments every entry of a resolver map. */
export function instrumentAll(map: Readonly<Record<string, GuardedResolver<unknown>>>, sink?: LogSink): Readonly<Record<string, GuardedResolver<unknown>>> {
  return Object.fromEntries(Object.entries(map).map(([key, fn]) => [key, instrumented(key, fn, sink)]));
}
