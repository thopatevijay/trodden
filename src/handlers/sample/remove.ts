import { AdminError } from '../../adapters/jira/admin';
import { deleteObject, hasUntaggedIssues, readStatus } from '../../adapters/jira/sample-issues';
import { heartbeat, listObjects, markObjectRemoved, transitionSample, type SampleObjectRow, type SampleRow } from '../../adapters/sql/sample';
import { SAMPLE_LABEL } from '../../domain/sample/plan';
import { looksLikeSampleStatus } from '../../domain/sample/refund-ground-truth';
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
/** Wait before retrying a delete that timed out (the project delete runs on in Jira). */
export const REMOVE_RETRY_S = 15;

const order = (o: SampleObjectRow): number => OBJECT_KINDS.indexOf(o.kind as ObjectKind);

/**
 * Deletes one recorded object. A status is read first and left alone unless it looks like one the
 * sample created (never a reserved name such as "Closed"): the recorded list can come from a project
 * property, which is user-editable (ADR-0012), and a status is global, used by other workflows.
 */
async function removeOne(deps: SampleDeps, row: SampleRow, o: SampleObjectRow): Promise<void> {
  if (o.kind === 'status') {
    const status = await readStatus(deps.app, o.objectId);
    if (status === null) return;
    if (!looksLikeSampleStatus(status)) {
      logEvent(deps, 'sample-seed', 'sample_remove_foreign_status', { projectId: row.projectId, objectId: o.objectId });
      return;
    }
  }
  const outcome = await deleteObject(deps.app, o.kind as ObjectKind, o.objectId);
  if (outcome === 'kept') logEvent(deps, 'sample-seed', 'sample_remove_kept', { projectId: row.projectId, kind: o.kind, objectId: o.objectId });
}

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
      await removeOne(deps, row, o);
      await markObjectRemoved(row.projectId, o.kind, o.objectId, deps.now(), deps.sql);
      removed++;
      await heartbeat(row.projectId, removed, deps.now(), deps.sql);
    }
  } catch (err: unknown) {
    // Deletes are idempotent, so a 429 or a timeout just tries again. A project with ~50 items takes
    // Jira longer than one call's timeout to delete; it finishes anyway, and the retry sees 404 (live run).
    if (err instanceof AdminError && (err.code === 'rate_limited' || err.code === 'timeout')) {
      await heartbeat(row.projectId, removed, deps.now(), deps.sql);
      await deps.push({ projectId: row.projectId }, err.code === 'timeout' ? REMOVE_RETRY_S : Math.min(120, Math.max(5, err.retryAfter ?? 10)));
      logEvent(deps, 'sample-seed', 'sample_remove_retry', { projectId: row.projectId, code: err.code });
      return 'requeued';
    }
    return failRemoval(deps, row, err instanceof AdminError ? err.code : 'other');
  }
  await transitionSample(row.projectId, { from: ['removing'], to: 'removed', now: deps.now() }, deps.sql);
  logEvent(deps, 'sample-seed', 'sample_removed', { projectId: row.projectId, count: objects.length });
  return 'ready';
}
