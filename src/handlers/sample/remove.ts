import { AdminError } from '../../adapters/jira/admin';
import { deleteObject, hasUntaggedIssues } from '../../adapters/jira/sample-issues';
import { heartbeat, listObjects, markObjectRemoved, transitionSample, type SampleObjectRow, type SampleRow } from '../../adapters/sql/sample';
import { SAMPLE_LABEL } from '../../domain/sample/plan';
import { OBJECT_KINDS, type ObjectKind } from '../../domain/sample/schema';
import { logEvent, type SampleDeps } from './deps';
import type { RoundResult } from './seed';

/**
 * One removal round (M2-04 scope 6). The project goes first: deleting it removes its work items,
 * because per-issue deletes are 403 for the admin on the business template (M0-02 "Teardown"). It is
 * deleted only when every item in it carries the sample label, so nothing Trodden did not create is
 * ever lost. Then the recorded objects, in M0-02's order, each delete idempotent.
 */

export const REMOVE_ROUND_MS = 45_000;

const order = (o: SampleObjectRow): number => OBJECT_KINDS.indexOf(o.kind as ObjectKind);

async function failRemoval(deps: SampleDeps, row: SampleRow, code: string): Promise<RoundResult> {
  await transitionSample(row.projectId, { from: ['removing'], to: 'failed', errorCode: code === 'foreign_items' ? code : `remove:${code}`, now: deps.now() }, deps.sql);
  logEvent(deps, 'sample-seed', 'sample_remove_failed', { projectId: row.projectId, code });
  return 'failed';
}

export async function removeRound(deps: SampleDeps, row: SampleRow): Promise<RoundResult> {
  const deadline = deps.now() + REMOVE_ROUND_MS;
  const objects = (await listObjects(row.projectId, deps.sql)).filter((o) => order(o) >= 0).sort((a, b) => order(a) - order(b));
  let removed = objects.filter((o) => o.removed).length;
  try {
    for (const o of objects.filter((x) => !x.removed)) {
      if (deps.now() > deadline) {
        await heartbeat(row.projectId, removed, deps.now(), deps.sql);
        await deps.push({ projectId: row.projectId });
        return 'requeued';
      }
      if (o.kind === 'project' && (await hasUntaggedIssues(deps.app, o.objectId, SAMPLE_LABEL))) return failRemoval(deps, row, 'foreign_items');
      const outcome = await deleteObject(deps.app, o.kind as ObjectKind, o.objectId);
      if (outcome === 'kept') logEvent(deps, 'sample-seed', 'sample_remove_kept', { projectId: row.projectId, kind: o.kind, objectId: o.objectId });
      await markObjectRemoved(row.projectId, o.kind, o.objectId, deps.now(), deps.sql);
      removed++;
      await heartbeat(row.projectId, removed, deps.now(), deps.sql);
    }
  } catch (err: unknown) {
    if (err instanceof AdminError && err.code === 'rate_limited') {
      await heartbeat(row.projectId, removed, deps.now(), deps.sql);
      await deps.push({ projectId: row.projectId }, Math.min(120, Math.max(5, err.retryAfter ?? 10)));
      return 'requeued';
    }
    return failRemoval(deps, row, err instanceof AdminError ? err.code : 'other');
  }
  await transitionSample(row.projectId, { from: ['removing'], to: 'removed', now: deps.now() }, deps.sql);
  logEvent(deps, 'sample-seed', 'sample_removed', { projectId: row.projectId, count: objects.length });
  return 'ready';
}
