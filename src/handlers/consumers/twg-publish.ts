import { createHash } from 'node:crypto';
import { Queue } from '@forge/events';
import { getConnectionId } from '../../adapters/graph/connection';
import { deleteDocument, forgeGraph, upsertDocument, type GraphApi, type GraphOutcome } from '../../adapters/graph';
import { browseScheme, browseUsers, projectInfo, siteBaseUrl, type ProjectInfo } from '../../adapters/jira/browse';
import { jiraClient, RateLimited } from '../../adapters/jira/client';
import { forgeTransport, JiraError, type JiraTransport } from '../../adapters/jira/http';
import { correlationId, emitVia, metered } from '../../adapters/jira/points';
import { asAppUsersTransport, lookupNames } from '../../adapters/jira/users';
import { forgeKvs, getProcedureSettings, type KeyValueStore } from '../../adapters/kvs/store';
import type { ClientOptions } from '../../adapters/sql/client';
import { ensureMigrated } from '../../adapters/sql/migrate';
import { latestVersionRef, setTwgStatus, twgVersion, type TwgVersion } from '../../adapters/sql/twg';
import { procedureById, type ProcedureRow } from '../../adapters/sql/versions';
import { audienceText, mapPrincipals, schemeReason, USER_CAP, type Audience, type BrowseScheme } from '../../domain/delivery/principals';
import { statusLabel, type TwgStatus } from '../../domain/delivery/status';
import { twgDocument } from '../../domain/delivery/twg-document';
import { parseIssueTypeId, parseProjectId, type ProjectId } from '../../domain/ids';
import { namesFor } from '../action/get-approved-procedure';
import { jsonLog, MAX_DELAY_SEC } from './pipeline';

/**
 * The `twg-publish` consumer (ADR-0025 amended, ADR-0005, M3-06). The event carries only
 * `{ versionId }`: pushed on approval (VersionApproved), retirement (ProcedureRetired), Retry and the
 * hourly sweep. Only the procedure's newest version is acted on; a message for an older one is a
 * no-op. The audience is read from Jira as the app (BROWSE grants, then the users holding BROWSE),
 * the one renderer builds the document, and the result is written to the version's `twg_status`.
 * Idempotent: the same audience on a published version writes nothing and calls nothing.
 */
export const TWG_QUEUE = 'twg-publish';
export type TwgEvent = { readonly versionId: string };
export type PublishOutcome = 'done' | 'not_connected' | 'unpublishable' | 'failed' | 'requeued' | 'duplicate' | 'stale' | 'not_found' | 'deleted';

export interface TwgPublishDeps {
  /** Raw Jira transport, as the app; wrapped with the counting client (5xx backoff, 429 → RateLimited). */
  readonly jira: JiraTransport;
  readonly graph: GraphApi;
  readonly client?: ClientOptions;
  /** KVS: the connection ID and the procedure's "Show names" setting. */
  readonly store: KeyValueStore;
  /** Display names as the app; called only with "Show names" on (the M3-07 hook). */
  readonly names: (accountIds: readonly string[]) => Promise<Map<string, string>>;
  readonly enqueue: (event: TwgEvent, delayInSeconds?: number) => Promise<void>;
  readonly now?: () => number;
  readonly log?: (line: Record<string, unknown>) => void;
}

/** Queue body parsing: only `{ versionId }` (an app ID). */
export function versionIdOf(event: { body?: unknown }): string | null {
  const b = event.body;
  const id = typeof b === 'object' && b !== null && 'versionId' in b ? b.versionId : null;
  return typeof id === 'string' && /^[A-Za-z0-9-]{1,64}$/.test(id) ? id : null;
}

/** sha-256 of the audience text, 16 hex characters: what `twg_reason` stores. */
export const fingerprint = (text: string): string => createHash('sha256').update(text).digest('hex').slice(0, 16);

export interface ResolvedAudience {
  readonly audience: Audience;
  readonly key: string;
  readonly project: ProjectInfo;
}

/**
 * The project's audience, as the app: grants first; the user list only when they can be mirrored.
 * The hourly sweep passes the scheme it has just read for the access signal (ADR-0034).
 */
export async function resolveAudience(jira: JiraTransport, projectId: ProjectId, readScheme?: BrowseScheme): Promise<ResolvedAudience> {
  const [scheme, project] = await Promise.all([readScheme ?? browseScheme(jira, projectId), projectInfo(jira, projectId)]);
  const users = schemeReason(scheme) === null ? await browseUsers(jira, project.key, USER_CAP + 1) : null;
  const audience = mapPrincipals(scheme, users);
  return { audience, key: fingerprint(audienceText(scheme, audience)), project };
}

/** The status the audience would leave on a published or unpublishable version, for comparison. */
export function sameAudience(current: TwgStatus, a: ResolvedAudience): boolean {
  if ('principals' in a.audience) return current.kind === 'done' && current.key === a.key;
  return current.kind === 'unpublishable' && current.reason === a.audience.unpublishable && current.key === a.key;
}

type Step = { readonly outcome: PublishOutcome; readonly status?: TwgStatus; readonly retryAfterSec?: number; readonly code?: string };

/** A graph outcome as the step's status; `retry` also asks for a requeue. */
function fromGraph(g: GraphOutcome, ok: TwgStatus, okOutcome: PublishOutcome): Step {
  if (g.kind === 'ok') return { outcome: okOutcome, status: ok };
  if (g.kind === 'not_connected') return { outcome: 'not_connected', status: { kind: 'not_connected' } };
  if (g.kind === 'retry') return { outcome: 'requeued', status: { kind: 'failed', code: g.code }, retryAfterSec: g.retryAfterSec, code: g.code };
  return { outcome: 'failed', status: { kind: 'failed', code: g.code }, code: g.code };
}

async function retire(v: TwgVersion, p: ProcedureRow, deps: TwgPublishDeps): Promise<Step> {
  if (v.status.kind === 'retired') return { outcome: 'duplicate' };
  const g = await deleteDocument(deps.graph, await getConnectionId(deps.store), p.id);
  // Not connected: there is nothing to delete (a disconnect deletes all connector data, M0-06).
  return g.kind === 'not_connected' ? { outcome: 'deleted', status: { kind: 'retired' } } : fromGraph(g, { kind: 'retired' }, 'deleted');
}

async function publish(v: TwgVersion, p: ProcedureRow, projectId: ProjectId, jira: JiraTransport, deps: TwgPublishDeps): Promise<Step> {
  const { now = Date.now } = deps;
  const resolved = await resolveAudience(jira, projectId);
  if (v.status.kind !== 'pending' && sameAudience(v.status, resolved)) return { outcome: 'duplicate' };
  const connectionId = await getConnectionId(deps.store);
  if (!('principals' in resolved.audience)) {
    const status: TwgStatus = { kind: 'unpublishable', reason: resolved.audience.unpublishable, key: resolved.key };
    // Published before with a wider audience: take the old copy down. Never a setObjects call here.
    if (v.status.kind === 'done') {
      const g = await deleteDocument(deps.graph, connectionId, p.id);
      if (g.kind === 'retry' || g.kind === 'failed') return fromGraph(g, status, 'unpublishable');
    }
    return { outcome: 'unpublishable', status };
  }
  if (connectionId === null) return v.status.kind === 'not_connected' ? { outcome: 'duplicate' } : { outcome: 'not_connected', status: { kind: 'not_connected' } };
  const { showNames } = await getProcedureSettings(p.id, deps.store);
  const issueTypeId = parseIssueTypeId(p.issueTypeId);
  if (issueTypeId === null) return { outcome: 'not_found' };
  const title = resolved.project.issueTypes.get(p.issueTypeId) ?? '';
  const names = await namesFor(v, { projectId, issueTypeId, projectKey: resolved.project.key, title }, showNames, { jira, names: deps.names });
  const doc = twgDocument(p.id, { n: v.n, steps: v.steps, approvedAt: v.approvedAt, fromCases: v.fromCases }, names, { showNames });
  const base = await siteBaseUrl(jira);
  const at = now();
  const meta = { url: `${base}/browse/${encodeURIComponent(resolved.project.key)}`, sequence: at, createdAt: new Date(v.approvedAt).toISOString(), updatedAt: new Date(at).toISOString() };
  const g = await upsertDocument(deps.graph, connectionId, doc, resolved.audience.principals, meta);
  return fromGraph(g, { kind: 'done', key: resolved.key }, 'done');
}

async function step(versionId: string, jira: JiraTransport, deps: TwgPublishDeps): Promise<Step & { procedureId?: string; n?: number }> {
  const { client = {} } = deps;
  const v = await twgVersion(versionId, client);
  if (v === null) return { outcome: 'not_found' };
  const latest = await latestVersionRef(v.procedureId, client);
  if (latest === null || latest.id !== v.id) return { outcome: 'stale', procedureId: v.procedureId, n: v.n };
  const p = await procedureById(v.procedureId, client);
  const projectId = parseProjectId(p?.projectId);
  if (p === null || projectId === null) return { outcome: 'not_found', procedureId: v.procedureId };
  const retired = p.retiredAt !== null && p.retiredAt >= v.approvedAt;
  try {
    const s = retired ? await retire(v, p, deps) : await publish(v, p, projectId, jira, deps);
    return { ...s, procedureId: p.id, n: v.n };
  } catch (err: unknown) {
    if (err instanceof RateLimited) return { outcome: 'requeued', retryAfterSec: err.retryAfterSec + 1, code: 'jira_rate_limited', procedureId: p.id, n: v.n, status: { kind: 'failed', code: 'jira_rate_limited' } };
    const code = err instanceof JiraError ? `jira_${err.code}` : 'internal';
    return { outcome: 'failed', status: { kind: 'failed', code }, code, procedureId: p.id, n: v.n };
  }
}

/**
 * Publishes (or deletes) one version and writes its status. A 429, 5xx or timeout writes `failed` and
 * requeues `{ versionId }` once with a delay; if it was already `failed`, the hourly sweep retries.
 */
export async function publishVersion(versionId: string, deps: TwgPublishDeps): Promise<PublishOutcome> {
  const { client = {}, now = Date.now, log = jsonLog } = deps;
  const started = now();
  // Every Jira read is metered under one correlation ID per message (M3-11, ADR-0020).
  const runId = correlationId('pub');
  const jira = jiraClient(metered(deps.jira, { flow: 'publication', runId, emit: emitVia(log), now }));
  const before = await twgVersion(versionId, client);
  const s = await step(versionId, jira, deps);
  if (s.status !== undefined) await setTwgStatus(versionId, s.status, client);
  let outcome = s.outcome;
  if (outcome === 'requeued') {
    if (before?.status.kind === 'failed') outcome = 'failed';
    else await deps.enqueue({ versionId }, Math.min(MAX_DELAY_SEC, s.retryAfterSec ?? 30));
  }
  log({ event: 'twg_publish', runId, versionId, procedureId: s.procedureId ?? null, versionN: s.n, outcome, status: s.status === undefined ? undefined : statusLabel(s.status), code: s.code, jiraCalls: jira.calls(), ms: now() - started });
  return outcome;
}

/** Pushes publication requests, at most 50 per push (Forge's limit). Bodies carry only `{ versionId }`. */
export async function pushPublications(versionIds: readonly string[], delayInSeconds?: number): Promise<void> {
  const queue = new Queue({ key: TWG_QUEUE });
  for (let i = 0; i < versionIds.length; i += 50) {
    await queue.push(versionIds.slice(i, i + 50).map((versionId) => ({ body: { versionId }, ...(delayInSeconds === undefined ? {} : { delayInSeconds }) })));
  }
}

export function forgeTwgPublishDeps(): TwgPublishDeps {
  const app = forgeTransport('app');
  return { jira: app, graph: forgeGraph, store: forgeKvs, names: (ids) => lookupNames(ids, { transport: asAppUsersTransport }), enqueue: (e, delay) => pushPublications([e.versionId], delay) };
}

/** Forge consumer: `consumer: [{ key, queue: twg-publish, function: twg-publish }]`. */
export async function handler(event: { body?: unknown }): Promise<void> {
  const versionId = versionIdOf(event);
  if (versionId === null) return;
  const migrated = await ensureMigrated({ waitMs: 20_000, source: 'twg-publish' });
  if (migrated.state !== 'ready') throw new Error(`migrations not ready: ${migrated.state}`);
  await publishVersion(versionId, forgeTwgPublishDeps());
}
