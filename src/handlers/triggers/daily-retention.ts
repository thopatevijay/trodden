import { deleteExpiredBatch, RETENTION_BATCH } from '../../adapters/sql/privacy';
import type { ClientOptions } from '../../adapters/sql/client';
import { retentionCutoff } from '../../domain/privacy/retention';
import { consoleSink, logLine } from '../../adapters/log';

/**
 * Daily scheduled trigger (ADR-0026): deletes `agent_read` audit rows older than 90 days, in
 * batches, until none are left or the time budget runs out (the next day continues). Idempotent.
 * Logs one JSON line `{"event":"retention","deleted":n,"batches":n,"done":bool,"ms":n}`.
 */

/** Stay well inside the 55 s limit of a scheduled trigger. */
export const RETENTION_BUDGET_MS = 40_000;

export interface RetentionDeps {
  readonly now?: () => number;
  readonly client?: ClientOptions;
  readonly budgetMs?: number;
  readonly batch?: number;
  readonly log?: (line: string) => void;
}

export interface RetentionResult {
  readonly deleted: number;
  readonly batches: number;
  readonly done: boolean;
}

export async function runRetention(deps: RetentionDeps = {}): Promise<RetentionResult> {
  const { now = Date.now, client = {}, budgetMs = RETENTION_BUDGET_MS, batch = RETENTION_BATCH, log = consoleSink } = deps;
  const started = now();
  const cutoff = retentionCutoff(started);
  let deleted = 0;
  let batches = 0;
  let done = false;
  while (now() - started < budgetMs) {
    const n = await deleteExpiredBatch(cutoff, batch, client);
    batches += 1;
    deleted += n;
    if (n < batch) {
      done = true;
      break;
    }
  }
  log(logLine('info', 'retention', { deleted, batches, done, ms: now() - started }));
  return { deleted, batches, done };
}

export async function handler(): Promise<void> {
  await runRetention();
}
