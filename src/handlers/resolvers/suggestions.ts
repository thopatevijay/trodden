import { Queue } from '@forge/events';
import { fetchCommentText } from '../../adapters/jira/comments';
import { forgeTransport, type JiraTransport } from '../../adapters/jira/http';
import { statusNames } from '../../adapters/jira/issueTypes';
import { issueRefs } from '../../adapters/jira/issues';
import { forgeKvs, getSuggestFromComments, setSuggestFromComments, type KeyValueStore } from '../../adapters/kvs/store';
import { appendAudit, type AuditDeps } from '../../adapters/sql/audit';
import type { ClientOptions } from '../../adapters/sql/client';
import { sqlRunStore, type RunRow, type RunStore } from '../../adapters/sql/runs';
import { appendSuggestionDecision, latestSuggestionDecisions, readRunSuggestions, type SuggestionAction } from '../../adapters/sql/suggestions';
import { findProcedure, type ProcedureRow } from '../../adapters/sql/versions';
import { secondBucket } from '../../domain/audit';
import { parseIssueId, parseProcedureId, parseProjectId, type IssueId, type StatusId } from '../../domain/ids';
import { quoteOf, supportOf, type StoredSuggestion, type SuggestionSource } from '../../domain/suggestions';
import { queueSuggest, SUGGEST_QUEUE } from '../consumers/discovery/suggest';
import type { RunResultV2 } from '../consumers/pipeline';
import type { ContextIds, ResolverRequest } from '../context';
import { notFound, userPermissions, type NotFound, type Permissions } from '../guard';
import { field } from './projectPage';

/**
 * Comment suggestion resolvers (M3-08, ADR-0011, ADR-0012, ADR-0026). The run comes from the payload
 * but is found only inside the context project; anything else is "not found". Reads need BROWSE (the
 * guard). Deciding and changing the setting need the procedure owner or a project admin, else "not
 * found". There is no bulk decision: `suggestions.decide` takes exactly one item.
 *
 * - `suggestions.list    { runId }` → state, "k of n sampled", and each item with its quote resolved
 *   now, **as the user**: the comment is fetched by ID and the stored offsets sliced. A source the user
 *   cannot see is "not found" for that source.
 * - `suggestions.decide  { runId, idx, action: accept | reject | undo }` → the refreshed view. Accept
 *   stores the ≤ 280-character quote (read as the user) and the source IDs; reject and undo store none.
 * - `suggestions.setting { runId, on? }` → `{ on }`; turning it on queues `suggest` for this run.
 */
export interface SuggestionsDeps {
  readonly store: RunStore;
  readonly client: ClientOptions;
  readonly perms: () => Permissions;
  /** Jira as the viewer: comments, issue keys and step names. */
  readonly userJira: JiraTransport;
  readonly kvs: KeyValueStore;
  readonly enqueue: (runId: string) => Promise<void>;
  readonly audit?: AuditDeps;
  readonly now: () => number;
  readonly newId?: () => string;
}

export function forgeSuggestionsDeps(): SuggestionsDeps {
  const queue = new Queue({ key: SUGGEST_QUEUE });
  return {
    store: sqlRunStore(),
    client: {},
    perms: userPermissions,
    userJira: forgeTransport('user'),
    kvs: forgeKvs,
    enqueue: async (runId) => void (await queue.push({ body: { runId } })),
    now: Date.now,
  };
}

/** Quotes tried per item before it shows without one. */
export const QUOTE_TRIES = 3;

export type BadRequest = { readonly ok: false; readonly error: 'bad_request'; readonly reason: 'bad_item' | 'bad_action' | 'bad_setting' | 'not_ready' | 'source_not_found' };
const bad = (reason: BadRequest['reason']): BadRequest => ({ ok: false, error: 'bad_request', reason });

export type SuggestionsState = 'off' | 'pending' | 'ready' | 'unavailable';
export type Decision = 'pending' | 'accepted' | 'rejected';

export interface SourceView {
  readonly issueId: string;
  /** The issue key as the viewer sees it; null = not found for this viewer. */
  readonly issueKey: string | null;
}

export interface ItemView {
  readonly idx: number;
  /** LLM wording, marked as suggested; untrusted, shown as plain text. */
  readonly label: string;
  readonly afterStepKey: string;
  readonly afterStep: string;
  /** Distinct sampled cases with a valid span, of `sampled`. */
  readonly k: number;
  /** The first source quote the viewer can read (≤ 280 characters), or null. */
  readonly quote: string | null;
  readonly sources: readonly SourceView[];
  readonly decision: Decision;
}

export interface SuggestionsView {
  readonly ok: true;
  readonly runId: string;
  readonly on: boolean;
  readonly state: SuggestionsState;
  /** Why there are no suggestions: a harness fallback reason or `jira_error`; null otherwise. */
  readonly reason: string | null;
  readonly sampled: number;
  readonly canDecide: boolean;
  readonly items: readonly ItemView[];
}

interface Found {
  readonly run: RunRow;
  readonly procedure: ProcedureRow;
  readonly role: 'owner' | 'admin' | null;
}

async function found(req: ResolverRequest, ctx: ContextIds, deps: SuggestionsDeps): Promise<Found | null> {
  const runId = field(req.payload, 'runId');
  const projectId = parseProjectId(ctx.projectId);
  if (projectId === null || typeof runId !== 'string' || runId.length === 0 || runId.length > 64) return null;
  const run = await deps.store.getRun(runId);
  const procedureId = parseProcedureId(run?.procedureId);
  if (run === null || procedureId === null || run.projectId !== projectId) return null;
  const procedure = await findProcedure(procedureId, projectId, deps.client);
  if (procedure === null) return null;
  const isOwner = ctx.accountId !== null && procedure.ownerAccountId === ctx.accountId;
  const role = isOwner ? 'owner' : (await deps.perms().isProjectAdmin(projectId)) ? 'admin' : null;
  return { run, procedure, role };
}

/** The first source whose comment the viewer can read, with its quote; null when none can be read. */
async function readableQuote(sources: readonly SuggestionSource[], jira: JiraTransport): Promise<{ quote: string; source: SuggestionSource } | null> {
  for (const s of sources.slice(0, QUOTE_TRIES)) {
    const text = await fetchCommentText(jira, s.issueId, s.commentId);
    const quote = text === null ? null : quoteOf(text, s);
    if (quote !== null) return { quote, source: s };
  }
  return null;
}

async function stepNames(run: RunRow, deps: SuggestionsDeps): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  const pid = parseProjectId(run.projectId);
  const names = pid === null ? new Map<StatusId, string>() : await statusNames(deps.userJira, pid).catch(() => new Map<StatusId, string>());
  for (const [id, name] of names) out.set(`status:${id}`, name);
  return out;
}

async function draftStepKeys(run: RunRow, store: RunStore): Promise<Set<string>> {
  const json = await store.getResult(run.id);
  const r = json === null ? null : (JSON.parse(json) as RunResultV2);
  return new Set(r?.kind === 'draft' ? r.draft.steps.map((s) => s.key as string) : []);
}

const decisionOf = (a: SuggestionAction | undefined): Decision => (a === 'accept' ? 'accepted' : a === 'reject' ? 'rejected' : 'pending');

async function viewOf(f: Found, deps: SuggestionsDeps): Promise<SuggestionsView> {
  const on = await getSuggestFromComments(f.procedure.id, deps.kvs);
  const base = { ok: true as const, runId: f.run.id, on, canDecide: f.role !== null };
  if (!on) return { ...base, state: 'off', reason: null, sampled: 0, items: [] };
  const stored = f.run.state === 'drafted' ? await readRunSuggestions(f.run.id, deps.client) : null;
  if (stored === null) return { ...base, state: 'pending', reason: null, sampled: 0, items: [] };
  if (stored.outcome.startsWith('fallback:')) return { ...base, state: 'unavailable', reason: stored.outcome.slice('fallback:'.length), sampled: stored.sampled, items: [] };
  const [decisions, names, keys] = await Promise.all([
    latestSuggestionDecisions(f.run.id, deps.client),
    stepNames(f.run, deps),
    draftStepKeys(f.run, deps.store),
  ]);
  const ids = [...new Set(stored.suggestions.flatMap((s) => s.sources.map((x) => x.issueId)))].flatMap((id) => {
    const p = parseIssueId(id);
    return p === null ? [] : [p];
  });
  const refs = ids.length === 0 ? new Map<IssueId, { key: string }>() : await issueRefs(deps.userJira, ids).catch(() => new Map<IssueId, { key: string }>());
  const items = await Promise.all(
    stored.suggestions.map(async (s: StoredSuggestion, idx): Promise<ItemView | null> => {
      if (!keys.has(s.afterStepKey)) return null;
      const visible = s.sources.filter((x) => refs.has(x.issueId));
      const q = await readableQuote(visible, deps.userJira);
      return {
        idx,
        label: s.label,
        afterStepKey: s.afterStepKey,
        afterStep: names.get(s.afterStepKey) ?? s.afterStepKey,
        k: supportOf(s),
        quote: q?.quote ?? null,
        sources: [...new Set(s.sources.map((x) => x.issueId as string))].map((issueId) => ({ issueId, issueKey: refs.get(issueId as IssueId)?.key ?? null })),
        decision: decisionOf(decisions.get(idx)?.action),
      };
    }),
  );
  return { ...base, state: 'ready', reason: null, sampled: stored.sampled, items: items.filter((i): i is ItemView => i !== null) };
}

export async function list(req: ResolverRequest, ctx: ContextIds, deps: SuggestionsDeps): Promise<SuggestionsView | NotFound> {
  const f = await found(req, ctx, deps);
  return f === null ? notFound() : viewOf(f, deps);
}

const ACTIONS: readonly SuggestionAction[] = ['accept', 'reject', 'undo'];

export async function decide(req: ResolverRequest, ctx: ContextIds, deps: SuggestionsDeps): Promise<SuggestionsView | BadRequest | NotFound> {
  const f = await found(req, ctx, deps);
  if (f === null || f.role === null || ctx.accountId === null) return notFound();
  const idx = field(req.payload, 'idx');
  const action = field(req.payload, 'action');
  if (typeof action !== 'string' || !(ACTIONS as readonly string[]).includes(action)) return bad('bad_action');
  if (!(await getSuggestFromComments(f.procedure.id, deps.kvs))) return bad('not_ready');
  const stored = f.run.state === 'drafted' ? await readRunSuggestions(f.run.id, deps.client) : null;
  if (stored === null || stored.outcome.startsWith('fallback:')) return bad('not_ready');
  const item = typeof idx === 'number' && Number.isInteger(idx) ? stored.suggestions[idx] : undefined;
  if (item === undefined || typeof idx !== 'number') return bad('bad_item');
  let quote: string | null = null;
  let sources: readonly SuggestionSource[] | null = null;
  if (action === 'accept') {
    const visible = (await issueRefs(deps.userJira, item.sources.map((s) => s.issueId)).catch(() => new Map<IssueId, unknown>())) as Map<IssueId, unknown>;
    const q = await readableQuote(
      item.sources.filter((s) => visible.has(s.issueId)),
      deps.userJira,
    );
    if (q === null) return bad('source_not_found');
    quote = q.quote;
    sources = item.sources;
  }
  const at = deps.now();
  const idemKey = `suggestion:${f.run.id}:${idx}:${action}:${secondBucket(at)}`;
  await appendSuggestionDecision(f.run.id, { idx, action: action as SuggestionAction, quote, sources, decidedBy: ctx.accountId, role: f.role, at, idemKey }, deps.client, deps.newId);
  await appendAudit(
    { kind: 'suggestion_decision', idemKey, actorAccountId: ctx.accountId, procedureId: f.procedure.id, data: { runId: f.run.id, idx, action, role: f.role } },
    { ...deps.client, ...deps.audit },
  );
  return viewOf(f, deps);
}

export type SettingResult = { readonly ok: true; readonly on: boolean; readonly canChange: boolean };

export async function setting(req: ResolverRequest, ctx: ContextIds, deps: SuggestionsDeps): Promise<SettingResult | BadRequest | NotFound> {
  const f = await found(req, ctx, deps);
  if (f === null) return notFound();
  const value = field(req.payload, 'on');
  if (value === undefined) return { ok: true, on: await getSuggestFromComments(f.procedure.id, deps.kvs), canChange: f.role !== null };
  if (f.role === null) return notFound();
  if (typeof value !== 'boolean') return bad('bad_setting');
  const on = await setSuggestFromComments(f.procedure.id, value, deps.kvs);
  if (on && f.run.state === 'drafted') {
    await queueSuggest(f.run.id, f.procedure.id, { enabled: () => Promise.resolve(true), enqueue: (e) => deps.enqueue(e.runId) });
  }
  return { ok: true, on, canChange: true };
}
