import { getSample } from '../../adapters/sql/sample';
import { parseProjectId } from '../../domain/ids';
import { forgeSampleDeps, logEvent, type SampleDeps } from '../sample/deps';
import { removeRound } from '../sample/remove';
import { seedRound, type RoundResult } from '../sample/seed';

/**
 * The `sample-queue` consumer (M2-04). The event carries only `{ projectId }` (ADR-0005); everything
 * else is read from SQL, so a stale or duplicate event is harmless: a sample that is not seeding or
 * removing is skipped. Declared as `consumer: [{key, queue, function}]` (BL-01 7654192199).
 */

export interface SampleEvent {
  readonly body?: { readonly projectId?: unknown };
}

export async function runSampleJob(deps: SampleDeps, event: SampleEvent): Promise<RoundResult> {
  const projectId = parseProjectId(event.body?.projectId);
  if (projectId === null) return 'skipped';
  if ((await deps.migrate()).state !== 'ready') {
    await deps.push({ projectId }, 30);
    return 'requeued';
  }
  const row = await getSample(projectId, deps.sql);
  if (row?.state === 'seeding') return seedRound(deps, row);
  if (row?.state === 'removing') return removeRound(deps, row);
  logEvent(deps, 'sample-seed', 'sample_job_skipped', { projectId, state: row?.state ?? null });
  return 'skipped';
}

let live: SampleDeps | null = null;

export async function handler(event: SampleEvent): Promise<void> {
  await runSampleJob((live ??= forgeSampleDeps()), event);
}
