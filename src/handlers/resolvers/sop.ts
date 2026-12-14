import { Queue } from '@forge/events';
import { forgeTransport, type JiraTransport } from '../../adapters/jira/http';
import { appendAudit, type AuditDeps } from '../../adapters/sql/audit';
import type { ClientOptions } from '../../adapters/sql/client';
import { sqlRunStore, type RunStore } from '../../adapters/sql/runs';
import { appendDecision, clearSop, latestDecisions, latestSop, proposals, saveSop, type DecisionAction, type Proposal } from '../../adapters/sql/sop';
import { findProcedure, type ProcedureRow } from '../../adapters/sql/versions';
import { secondBucket } from '../../domain/audit';
import { parseProcedureId } from '../../domain/ids';
import { countMapping, gaps, splitSop, validateMapping, type Count, type Gaps, type SentenceState, type SopMapping, type SplitError } from '../../domain/sop';
import { SOP_QUEUE, type SopMapEvent } from '../consumers/sop-map';
import type { ContextIds, ResolverRequest } from '../context';
import { notFound, userPermissions, type NotFound, type Permissions } from '../guard';
import { sopBasis, type SopBasis } from '../sop/basis';
import { field } from './projectPage';

/**
 * SOP resolvers (M3-01, ADR-0011, ADR-0022). The project comes only from `req.context`; the payload
 * carries the procedure selector (checked inside the context project), the SOP text, and one decision
 * at a time. Reads need BROWSE (the guard); writes need the procedure owner or a project admin, else
 * "not found". There is no bulk decision: `sop.decide` takes exactly one sentence.
 *
 * - `sop.save   { procedureId, text }` → status; the text is split here and mapped by the `sop-map` consumer
 * - `sop.status { procedureId }`       → `{ state: 'none' | 'mapping' | 'mapped', rev, sentences, source, reason }`
 * - `sop.get    { procedureId }`       → sentences, proposals, decisions, counts, gaps, allowed IDs
 * - `sop.decide { procedureId, rev, sentence, action, mapping? }` → the refreshed view
 * - `sop.clear  { procedureId }`       → removes the SOP
 */
export interface SopDeps {
  readonly client: ClientOptions;
  readonly store: RunStore;
  readonly perms: () => Permissions;
  /** Jira as the viewer: names for the view and the manual-mapping lists. */
  readonly userJira: JiraTransport;
  readonly enqueue: (event: SopMapEvent) => Promise<void>;
  readonly audit?: AuditDeps;
  readonly now: () => number;
  readonly newId?: () => string;
}

export function forgeSopDeps(): SopDeps {
  const queue = new Queue({ key: SOP_QUEUE });
  return {
    client: {},
    store: sqlRunStore(),
    perms: userPermissions,
    userJira: forgeTransport('user'),
    enqueue: async (e) => void (await queue.push({ body: { procedureId: e.procedureId, rev: e.rev } })),
    now: Date.now,
  };
}

export type BadRequest = { readonly ok: false; readonly error: 'bad_request'; readonly reason: SplitError | 'bad_text' | 'stale_rev' | 'bad_sentence' | 'bad_action' | 'unknown_mapping' | 'no_procedure_found' | 'busy' };

async function procedureIn(req: ResolverRequest, ctx: ContextIds, deps: SopDeps): Promise<ProcedureRow | null> {
  const id = parseProcedureId(field(req.payload, 'procedureId'));
  return id === null || ctx.projectId === undefined ? null : findProcedure(id, ctx.projectId, deps.client);
}

async function roleOf(p: ProcedureRow, ctx: ContextIds, deps: SopDeps): Promise<'owner' | 'admin' | null> {
  if (ctx.accountId !== null && p.ownerAccountId === ctx.accountId) return 'owner';
  return ctx.projectId !== undefined && (await deps.perms().isProjectAdmin(ctx.projectId)) ? 'admin' : null;
}

const bad = (reason: BadRequest['reason']): BadRequest => ({ ok: false, error: 'bad_request', reason });

// ---- status ----------------------------------------------------------------------------------------

export type SopStatus =
  | { readonly ok: true; readonly state: 'none' }
  | { readonly ok: true; readonly state: 'mapping' | 'mapped'; readonly rev: number; readonly sentences: number; readonly source: 'llm' | 'fallback' | null; readonly reason: string | null };

async function statusOf(p: ProcedureRow, deps: SopDeps): Promise<SopStatus> {
  const sop = await latestSop(p.id, deps.client);
  if (sop === null) return { ok: true, state: 'none' };
  const props = await proposals(p.id, sop.rev, deps.client);
  const done = props.length >= sop.sentences.length;
  return { ok: true, state: done ? 'mapped' : 'mapping', rev: sop.rev, sentences: sop.sentences.length, source: props[0]?.source ?? null, reason: props.find((x) => x.reason !== null)?.reason ?? null };
}

export async function status(req: ResolverRequest, ctx: ContextIds, deps: SopDeps): Promise<SopStatus | NotFound> {
  const p = await procedureIn(req, ctx, deps);
  return p === null ? notFound() : statusOf(p, deps);
}

// ---- save / clear ------------------------------------------------------------------------------------

export async function save(req: ResolverRequest, ctx: ContextIds, deps: SopDeps): Promise<SopStatus | BadRequest | NotFound> {
  const p = await procedureIn(req, ctx, deps);
  if (p === null || ctx.accountId === null || (await roleOf(p, ctx, deps)) === null) return notFound();
  const text = field(req.payload, 'text');
  if (typeof text !== 'string') return bad('bad_text');
  const split = splitSop(text);
  if (!split.ok) return bad(split.error);
  let saved = await saveSop(p.id, text, split.sentences, ctx.accountId, deps.now(), deps.client, deps.newId);
  if (!saved.ok) saved = await saveSop(p.id, text, split.sentences, ctx.accountId, deps.now(), deps.client, deps.newId);
  if (!saved.ok) return bad('busy');
  await deps.enqueue({ procedureId: p.id, rev: saved.rev });
  return statusOf(p, deps);
}

export async function clear(req: ResolverRequest, ctx: ContextIds, deps: SopDeps): Promise<{ readonly ok: true } | NotFound> {
  const p = await procedureIn(req, ctx, deps);
  if (p === null || (await roleOf(p, ctx, deps)) === null) return notFound();
  await clearSop(p.id, deps.client);
  return { ok: true };
}

// ---- get ---------------------------------------------------------------------------------------------

export interface SentenceView {
  readonly idx: number;
  /** The owner's SOP text: untrusted, shown as plain text only. */
  readonly text: string;
  readonly proposal: SopMapping | null;
  readonly proposalSource: 'llm' | 'fallback' | null;
  readonly decision: DecisionAction | null;
  /** The mapping that counts: the confirmed or manual one; null while pending or rejected. */
  readonly mapping: SopMapping | null;
  /** Computed by the domain core for the mapping (or, while pending, the proposal); null for none. */
  readonly count: Count | null;
}

export interface SopView {
  readonly ok: true;
  readonly state: SopStatus['state'];
  readonly rev: number | null;
  readonly basis: { readonly versionN: number | null; readonly countsAvailable: boolean } | null;
  readonly sentences: readonly SentenceView[];
  readonly gaps: Gaps | null;
  /** Steps the procedure has, with display labels (for "practised, not written" and manual mapping). */
  readonly steps: readonly { readonly key: string; readonly activityId: string; readonly label: string | null; readonly support: { readonly n: number; readonly N: number } }[];
  /** The only IDs a manual mapping may use. */
  readonly allowed: { readonly activities: readonly { readonly id: string; readonly name: string }[]; readonly fields: readonly { readonly id: string; readonly name: string }[]; readonly ops: readonly string[] };
  readonly canDecide: boolean;
}

function stateOf(idx: number, proposal: Proposal | undefined, decision: ReturnType<typeof latestDecisionFor>): SentenceState {
  if (decision?.action === 'reject') return { idx, status: 'rejected' };
  if (decision !== undefined && decision.mapping !== null) return { idx, status: 'confirmed', mapping: decision.mapping };
  return { idx, status: 'pending', proposal: proposal?.mapping ?? { kind: 'none' } };
}
const latestDecisionFor = (m: Awaited<ReturnType<typeof latestDecisions>>, idx: number) => m.get(idx);

async function viewOf(p: ProcedureRow, ctx: ContextIds, deps: SopDeps): Promise<SopView> {
  const [st, role, basis] = await Promise.all([statusOf(p, deps), roleOf(p, ctx, deps), sopBasis(p, { client: deps.client, store: deps.store, jira: deps.userJira })]);
  const empty = { activities: [], fields: [], ops: [] as string[] };
  const allowedOut = (b: SopBasis | null) => (b === null ? empty : { activities: b.names.activities, fields: b.names.fields, ops: ['eq', 'neq', 'lt', 'lte', 'gt', 'gte', 'in'] });
  const base = { ok: true as const, canDecide: role !== null, steps: basis?.steps ?? [], allowed: allowedOut(basis), basis: basis === null ? null : { versionN: basis.versionN, countsAvailable: basis.facts !== null } };
  if (st.state === 'none') return { ...base, state: 'none', rev: null, sentences: [], gaps: null };
  const sop = await latestSop(p.id, deps.client);
  if (sop === null) return { ...base, state: 'none', rev: null, sentences: [], gaps: null };
  const [props, decisions] = await Promise.all([proposals(p.id, sop.rev, deps.client), latestDecisions(p.id, sop.rev, deps.client)]);
  const byIdx = new Map(props.map((x) => [x.idx, x]));
  const facts = basis?.facts ?? [];
  const steps = basis?.steps ?? [];
  const states = sop.sentences.map((s) => stateOf(s.idx, byIdx.get(s.idx), latestDecisionFor(decisions, s.idx)));
  const sentences: SentenceView[] = sop.sentences.map((s, i) => {
    const prop = byIdx.get(s.idx);
    const d = decisions.get(s.idx);
    const state = states[i] as SentenceState;
    const mapping = state.status === 'confirmed' ? state.mapping : null;
    const forCount = mapping ?? (state.status === 'pending' ? state.proposal : null);
    const count = forCount === null || (forCount.kind === 'activity' && basis?.facts === null) ? null : countMapping(forCount, steps, facts);
    return { idx: s.idx, text: s.text, proposal: prop?.mapping ?? null, proposalSource: prop?.source ?? null, decision: d?.action ?? null, mapping, count };
  });
  return { ...base, state: st.state, rev: sop.rev, sentences, gaps: basis === null ? null : gaps(states, steps, facts) };
}

export async function get(req: ResolverRequest, ctx: ContextIds, deps: SopDeps): Promise<SopView | NotFound> {
  const p = await procedureIn(req, ctx, deps);
  return p === null ? notFound() : viewOf(p, ctx, deps);
}

// ---- decide (one sentence per call) ------------------------------------------------------------------

const ACTIONS: readonly DecisionAction[] = ['confirm', 'reject', 'manual'];

export async function decide(req: ResolverRequest, ctx: ContextIds, deps: SopDeps): Promise<SopView | BadRequest | NotFound> {
  const p = await procedureIn(req, ctx, deps);
  if (p === null || ctx.accountId === null) return notFound();
  const role = await roleOf(p, ctx, deps);
  if (role === null) return notFound();
  const sop = await latestSop(p.id, deps.client);
  if (sop === null) return notFound();
  const rev = field(req.payload, 'rev');
  const idx = field(req.payload, 'sentence');
  const action = field(req.payload, 'action');
  if (rev !== sop.rev) return bad('stale_rev');
  if (typeof idx !== 'number' || !Number.isInteger(idx) || idx < 0 || idx >= sop.sentences.length) return bad('bad_sentence');
  if (typeof action !== 'string' || !(ACTIONS as readonly string[]).includes(action)) return bad('bad_action');
  let mapping: SopMapping | null = null;
  if (action === 'confirm') {
    mapping = (await proposals(p.id, sop.rev, deps.client)).find((x) => x.idx === idx)?.mapping ?? null;
    if (mapping === null) return bad('bad_sentence');
  } else if (action === 'manual') {
    const basis = await sopBasis(p, { client: deps.client, store: deps.store, jira: deps.userJira });
    if (basis === null) return bad('no_procedure_found');
    const raw = field(req.payload, 'mapping');
    mapping = validateMapping(raw, basis.allowed);
    const askedNone = typeof raw === 'object' && raw !== null && (raw as { kind?: unknown }).kind === 'none';
    if (mapping.kind === 'none' && !askedNone) return bad('unknown_mapping');
  }
  const at = deps.now();
  const idemKey = `sop:${p.id}:${sop.rev}:${idx}:${action}:${secondBucket(at)}`;
  await appendDecision(p.id, sop.rev, { idx, action: action as DecisionAction, mapping, role, at, idemKey, decidedBy: ctx.accountId }, deps.client, deps.newId);
  await appendAudit(
    { kind: 'sop_decision', idemKey, actorAccountId: ctx.accountId, procedureId: p.id, data: { rev: sop.rev, sentence: idx, action, role } },
    { ...deps.client, ...deps.audit },
  );
  return viewOf(p, ctx, deps);
}
