import { Queue } from '@forge/events';
import { changeRecords, fetchStatusHistories } from '../../adapters/jira/changelog';
import { jiraClient, RateLimited } from '../../adapters/jira/client';
import { forgeTransport, JiraError, type JiraTransport } from '../../adapters/jira/http';
import { issueForCheck } from '../../adapters/jira/issues';
import { correlationId, emitVia, metered } from '../../adapters/jira/points';
import { insertCheck } from '../../adapters/sql/checks';
import type { ClientOptions } from '../../adapters/sql/client';
import { ensureMigrated } from '../../adapters/sql/migrate';
import { getCurrent, procedureForWorkType } from '../../adapters/sql/versions';
import { replay } from '../../domain/conformance';
import { buildCase } from '../../domain/history';
import { parseIssueId, parseIssueTypeId, parseProjectId, type FieldId, type IssueId, type ProcedureId } from '../../domain/ids';
import type { VersionSteps } from '../../domain/procedure/version';
import { isCompound } from '../../domain/rules/condition';
import { driftAfterCheck } from './drift-evaluate';
import { jsonLog, MAX_DELAY_SEC } from './pipeline';

/**
 * The `conformance` consumer (ADR-0005, ADR-0029): one resolved issue, replayed against its
 * procedure's current version, written as one append-only check. Idempotent on the check's UNIQUE
 * key. The event carries only `{ issueId }`; everything else is read from Jira as the app and from SQL.
 */
export const CONFORMANCE_QUEUE = 'conformance';
export type ConformanceEvent = { readonly issueId: string };
export type CheckOutcome = 'checked' | 'duplicate' | 'no_version' | 'before_approval' | 'not_found' | 'requeued' | 'failed';

/** Called after a check is written: drift evaluation (M3-04, `drift-evaluate.ts`). */
export type AfterCheck = (procedureId: ProcedureId, versionN: number) => Promise<void>;
export const afterCheck: AfterCheck = driftAfterCheck;

export interface ConformanceDeps {
  /** Raw Jira transport, as the app; wrapped with the counting client (5xx backoff, 429 → RateLimited). */
  readonly jira: JiraTransport;
  readonly enqueue: (event: ConformanceEvent, delayInSeconds?: number) => Promise<void>;
  readonly client?: ClientOptions;
  readonly afterCheck?: AfterCheck;
  readonly now?: () => number;
  readonly random?: () => number;
  readonly newId?: () => string;
  readonly log?: (line: Record<string, unknown>) => void;
}

/** Queue body parsing: only `{ issueId }` with a Jira ID is accepted. */
export function issueIdOf(event: { body?: unknown }): IssueId | null {
  const b = event.body;
  return typeof b === 'object' && b !== null && 'issueId' in b ? parseIssueId(b.issueId) : null;
}

/** The field IDs the version's branch rules read: the only attributes a check fetches. */
export function ruleFieldIds(v: VersionSteps): FieldId[] {
  const ids = v.branches.flatMap((b) => (b.kind !== 'rule' ? [] : isCompound(b.rule) ? b.rule.all.map((c) => c.fieldId) : [b.rule.fieldId]));
  return [...new Set(ids)];
}

type Step = { readonly outcome: CheckOutcome; readonly procedureId?: ProcedureId; readonly fields?: Record<string, unknown> };

async function check(issueId: IssueId, jira: JiraTransport, deps: ConformanceDeps): Promise<Step> {
  const { client = {}, now = Date.now } = deps;
  const found = await issueForCheck(jira, issueId);
  const projectId = parseProjectId(found?.projectId);
  const issueTypeId = parseIssueTypeId(found?.issue.issueTypeId);
  if (found === null || projectId === null || issueTypeId === null) return { outcome: 'not_found' };
  const procedureId = await procedureForWorkType(projectId, issueTypeId, client);
  const current = procedureId === null ? null : await getCurrent(procedureId, client);
  if (procedureId === null || current === null) return { outcome: 'no_version' };
  if (found.issue.resolvedAt < current.approvedAt) return { outcome: 'before_approval', procedureId };
  const fields = ruleFieldIds(current.steps);
  const withAttributes = fields.length === 0 ? found : await issueForCheck(jira, issueId, fields);
  if (withAttributes === null) return { outcome: 'not_found', procedureId };
  const issue = withAttributes.issue;
  const histories = await fetchStatusHistories(jira, [issueId]);
  const c = buildCase({ issueId, projectId, issueTypeId, resolvedAt: issue.resolvedAt, attributes: issue.attributes, changes: changeRecords(issue, histories.get(issueId) ?? []), teamFieldId: null });
  const result = replay(c, current.steps);
  const detail = { deviations: result.deviations, unknownActivities: result.unknownActivities };
  const write = await insertCheck({ issueId, resolvedAt: issue.resolvedAt, versionN: current.n, procedureId, verdict: result.verdict, detail, createdAt: now() }, client, deps.newId);
  if (write === 'inserted') await (deps.afterCheck ?? afterCheck)(procedureId, current.n);
  const outcome: CheckOutcome = write === 'inserted' ? 'checked' : 'duplicate';
  const counts = { versionN: current.n, verdict: result.verdict, deviations: result.deviations.length, unknown: result.unknownActivities.length, lagMs: now() - issue.resolvedAt };
  return { outcome, procedureId, fields: counts };
}

/** Checks one issue. A 429 requeues `{ issueId }` after `Retry-After` plus jitter; other failures are left to the reconciler. */
export async function checkIssue(issueId: IssueId, deps: ConformanceDeps): Promise<CheckOutcome> {
  const { now = Date.now, random = Math.random, log = jsonLog } = deps;
  const started = now();
  const runId = correlationId('chk');
  const jira = jiraClient(metered(deps.jira, { flow: 'conformance', runId, emit: emitVia(log), now }), { random });
  try {
    const step = await check(issueId, jira, deps);
    log({ event: 'conformance', runId, issueId, procedureId: step.procedureId ?? null, outcome: step.outcome, ...step.fields, jiraCalls: jira.calls(), ms: now() - started });
    return step.outcome;
  } catch (err: unknown) {
    if (err instanceof RateLimited) {
      const delay = Math.min(MAX_DELAY_SEC, err.retryAfterSec + 1 + Math.floor(random() * 10));
      await deps.enqueue({ issueId }, delay);
      log({ event: 'conformance', runId, issueId, outcome: 'rate_limited', delaySec: delay, jiraCalls: jira.calls() });
      return 'requeued';
    }
    const code = err instanceof JiraError ? err.code : 'internal';
    log({ event: 'conformance', runId, issueId, outcome: 'failed', code, jiraCalls: jira.calls(), ms: now() - started });
    return 'failed';
  }
}

/** Pushes check requests, at most 50 per push (Forge's limit). Bodies carry only `{ issueId }`. */
export async function pushChecks(issueIds: readonly string[], delayInSeconds?: number): Promise<void> {
  const queue = new Queue({ key: CONFORMANCE_QUEUE });
  for (let i = 0; i < issueIds.length; i += 50) {
    await queue.push(issueIds.slice(i, i + 50).map((issueId) => ({ body: { issueId }, ...(delayInSeconds === undefined ? {} : { delayInSeconds }) })));
  }
}

export function forgeConformanceDeps(): ConformanceDeps {
  return { jira: forgeTransport('app'), enqueue: (event, delay) => pushChecks([event.issueId], delay) };
}

/** Forge consumer: `consumer: [{ key, queue: conformance, function: conformance-check }]`. */
export async function handler(event: { body?: unknown }): Promise<void> {
  const issueId = issueIdOf(event);
  if (issueId === null) return;
  const migrated = await ensureMigrated({ waitMs: 20_000, source: 'conformance-check' });
  if (migrated.state !== 'ready') throw new Error(`migrations not ready: ${migrated.state}`);
  await checkIssue(issueId, forgeConformanceDeps());
}
