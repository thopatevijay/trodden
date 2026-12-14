import { forgeTransport, type JiraTransport } from '../../adapters/jira/http';
import { forgeHarnessDeps, type HarnessDeps } from '../../adapters/llm/harness';
import { mapSop, SOP_MAX_CALLS } from '../../adapters/llm/sop-mapping';
import type { ClientOptions } from '../../adapters/sql/client';
import { ensureMigrated } from '../../adapters/sql/migrate';
import { runLlmCalls, sqlRunStore, type RunStore } from '../../adapters/sql/runs';
import { latestSop, proposals, writeProposals } from '../../adapters/sql/sop';
import { procedureById } from '../../adapters/sql/versions';
import { parseProcedureId, type ProcedureId } from '../../domain/ids';
import { NONE } from '../../domain/sop';
import { sopBasis } from '../sop/basis';
import { jsonLog } from './pipeline';

/**
 * The `sop-map` consumer (M3-01, ADR-0005, ADR-0022). The event carries only `{ procedureId, rev }`.
 * It maps the current revision's sentences once (LLM through the M2-06 harness, or the fallback),
 * writing one proposal per sentence in one statement. Idempotent: a stale revision, or a revision
 * whose proposals exist, is skipped; the UNIQUE (procedure_id, rev, sentence_idx) key absorbs a race.
 */
export const SOP_QUEUE = 'sop-map';
export type SopMapEvent = { readonly procedureId: string; readonly rev: number };
export type SopMapOutcome = 'mapped' | 'fallback' | 'stale' | 'noop' | 'no_basis';

export interface SopMapDeps {
  readonly client: ClientOptions;
  readonly store: RunStore;
  /** Jira as the app: statuses and field names for the data block. */
  readonly jira: JiraTransport;
  readonly harness: HarnessDeps;
  readonly callsUsed: (runId: string) => Promise<number>;
  readonly now: () => number;
  readonly log?: (line: Record<string, unknown>) => void;
}

export function forgeSopMapDeps(): SopMapDeps {
  return { client: {}, store: sqlRunStore(), jira: forgeTransport('app'), harness: forgeHarnessDeps(), callsUsed: (runId) => runLlmCalls(runId), now: Date.now };
}

/** Queue body parsing: only `{ procedureId, rev }`. */
export function sopEventOf(event: { body?: unknown }): { procedureId: ProcedureId; rev: number } | null {
  const b = event.body;
  if (typeof b !== 'object' || b === null) return null;
  const { procedureId, rev } = b as { procedureId?: unknown; rev?: unknown };
  const id = parseProcedureId(procedureId);
  return id !== null && typeof rev === 'number' && Number.isInteger(rev) && rev > 0 ? { procedureId: id, rev } : null;
}

export async function mapRevision(procedureId: ProcedureId, rev: number, deps: SopMapDeps): Promise<SopMapOutcome> {
  const { client, now, log = jsonLog } = deps;
  const sop = await latestSop(procedureId, client);
  if (sop === null || sop.rev !== rev) return 'stale';
  if ((await proposals(procedureId, rev, client)).length >= sop.sentences.length) return 'noop';
  const p = await procedureById(procedureId, client);
  const basis = p === null ? null : await sopBasis(p, { client, store: deps.store, jira: deps.jira });
  if (basis === null) {
    await writeProposals(procedureId, rev, sop.sentences.map(() => NONE), 'fallback', 'no_basis', now(), client);
    log({ event: 'sop_map', procedureId, outcome: 'no_basis', count: sop.sentences.length });
    return 'no_basis';
  }
  const used = await deps.callsUsed(basis.runId);
  const r = await mapSop(
    {
      runId: basis.runId,
      allowed: basis.allowed,
      maxCalls: used + SOP_MAX_CALLS,
      envelope: {
        sentences: sop.sentences.map((s) => ({ sentence: s.idx, text: s.text })),
        steps: basis.steps.map((s) => ({ key: s.key, name: s.label ?? s.key })),
        activities: basis.names.activities,
        fields: basis.names.fields,
      },
    },
    deps.harness,
  );
  const reason = r.source === 'fallback' ? r.reason : null;
  const written = await writeProposals(procedureId, rev, r.mappings, r.source, reason, now(), client);
  log({ event: 'sop_map', procedureId, runId: basis.runId, outcome: r.source === 'llm' ? 'mapped' : 'fallback', code: reason ?? undefined, count: sop.sentences.length, cases: written });
  return r.source === 'llm' ? 'mapped' : 'fallback';
}

/** Forge consumer: `consumer: [{ key, queue: sop-map, function: sop-map }]`. */
export async function handler(event: { body?: unknown }): Promise<void> {
  const e = sopEventOf(event);
  if (e === null) return;
  const migrated = await ensureMigrated({ waitMs: 20_000, source: 'sop-map' });
  if (migrated.state !== 'ready') throw new Error(`migrations not ready: ${migrated.state}`);
  await mapRevision(e.procedureId, e.rev, forgeSopMapDeps());
}
