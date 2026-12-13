import { Queue } from '@forge/events';
import { forgeAdminTransport, type AdminTransport } from '../../adapters/jira/admin';
import type { ClientOptions } from '../../adapters/sql/client';
import { logLine, type LogFields } from '../../adapters/log';
import { ensureMigrated, type MigrationState } from '../../adapters/sql/migrate';
import { pushChecks } from '../consumers/conformance-check';

/**
 * What the sample module needs from the outside, so tests can replay recorded Jira responses and
 * run the real SQL statements on SQLite. Queue bodies carry only IDs:
 * `{ projectId }`, or `{ projectId, batchSeed }` for a simulate batch (ADR-0005).
 */
export interface SampleJob {
  readonly projectId: string;
  /** Set only for a "Simulate new work" batch (M3-05): the batch's first seed index. */
  readonly batchSeed?: number;
}

export interface SampleDeps {
  /** Jira as the clicking admin (resolvers): the schema runs as the user (ADR-0021). */
  readonly user: AdminTransport;
  /** Jira as the app (the consumer has no user; M0-02 measured asApp on every step). */
  readonly app: AdminTransport;
  readonly sql: ClientOptions;
  readonly push: (job: SampleJob, delaySeconds?: number) => Promise<void>;
  /** Queues a resolved case's conformance check: `{ issueId }` on M3-03's `conformance` queue. */
  readonly check: (issueId: string) => Promise<void>;
  readonly migrate: () => Promise<MigrationState>;
  readonly now: () => number;
  readonly log: (line: string) => void;
}

export const SAMPLE_QUEUE = 'sample-queue';

/**
 * One chain per sample: the queue's concurrency key keeps at most one consumer running for a
 * project, so a resume can never race a live run (UNIQUE claims are the second line).
 */
export function forgePush(queue: Pick<Queue, 'push'> = new Queue({ key: SAMPLE_QUEUE })): SampleDeps['push'] {
  return async (job, delaySeconds) => {
    const body: SampleJob = job.batchSeed === undefined ? { projectId: job.projectId } : { projectId: job.projectId, batchSeed: job.batchSeed };
    await queue.push({
      body: { ...body },
      concurrency: { key: `sample-${job.projectId}`, limit: 1 },
      ...(delaySeconds === undefined ? {} : { delayInSeconds: Math.max(0, Math.min(900, Math.round(delaySeconds))) }),
    });
  };
}

export function forgeSampleDeps(): SampleDeps {
  return {
    user: forgeAdminTransport('user'),
    // The consumer has a 300 s budget: a project delete with ~50 items outlasts 10 s (live run).
    app: forgeAdminTransport('app', 30_000),
    sql: {},
    push: forgePush(),
    check: (issueId) => pushChecks([issueId]),
    migrate: () => ensureMigrated({ source: 'sample' }),
    now: () => Date.now(),
    log: (line) => console.log(line),
  };
}

/** Which side wrote a line: the admin resolvers or the `sample-seed` consumer (`forge logs | grep '"sample-seed"'`). */
export type SampleStep = 'sample' | 'sample-seed';

/** One JSON line through the allow-listed logger (ADR-0015): IDs, codes and counts, never Jira text (ADR-0012). */
export function logEvent(deps: Pick<SampleDeps, 'log'>, step: SampleStep, event: string, fields: LogFields): void {
  deps.log(logLine(event.endsWith('failed') ? 'warn' : 'info', event, { ...fields, step }));
}
