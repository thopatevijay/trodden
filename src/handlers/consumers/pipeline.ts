import { Queue } from '@forge/events';
import { forgeTransport, JiraError, type JiraTransport } from '../../adapters/jira/http';
import { log as writeLog, type LogLevel } from '../../adapters/log';
import type { LeaseOptions } from '../../adapters/kvs/lease';
import { forgeKvs, getProjectTeamField, type KeyValueStore } from '../../adapters/kvs/store';
import { sampleTeamField } from '../../adapters/sql/sample';
import { sqlRunStore, type RunRow, type RunStore, type TransitionExtra } from '../../adapters/sql/runs';
import type { Draft } from '../../domain/draft';
import type { BranchRule } from '../../domain/rules/decision-rules';
import type { DfgEdge, FieldId, IssueId, NoDominantPath, NotEnoughSignal, ReworkLoop, Variant } from '../../domain';
import { parseProjectId, type ProjectId } from '../../domain/ids';
import { nextRunState, type RunEvent, type RunState } from '../../domain/run';
import type { CaseFacts } from '../../domain/sop/count';

/**
 * Shared pieces of the discovery pipeline (ADR-0005): two queues whose events carry only `{ runId }`,
 * the run checkpoint (`run.step`), error codes and the `run_result` shape (aggregates only, ADR-0003).
 */

/** The only queue body the pipeline sends. */
export type DiscoveryEvent = { runId: string };

export const COLLECT_QUEUE = 'discovery-queue';
export const LABEL_QUEUE = 'discovery-label';
/** `run.step` checkpoints. */
export const STEP = { collected: 'collected', labelled: 'labelled' } as const;
/** A 429 is requeued this many times; the next 429 fails the run (the fifth, counting the first). */
export const MAX_RATE_LIMIT_REQUEUES = 4;
/** Forge's longest queue delay. */
export const MAX_DELAY_SEC = 900;
/** Wait for a held lease. */
export const LEASE_RETRY_SEC = 30;

export const ERROR = {
  rateLimited: 'JIRA_RATE_LIMITED',
  jira: 'JIRA_ERROR',
  timeout: 'JIRA_TIMEOUT',
  notEnoughSignal: 'NOT_ENOUGH_SIGNAL',
  noDominantPath: 'NO_DOMINANT_PATH',
  invalidDraft: 'INVALID_DRAFT',
  internal: 'INTERNAL',
} as const;
export type ErrorCode = (typeof ERROR)[keyof typeof ERROR];

/** Mining aggregates kept beside the draft for the review screen (M2-07): no per-event data. */
export interface MiningAggregates {
  readonly variants: readonly Variant[];
  readonly outliers: readonly IssueId[];
  readonly reworkLoops: readonly ReworkLoop[];
  readonly filteredEdges: readonly DfgEdge[];
  /**
   * Per-case facts for SOP counting (M3-01): activity IDs and decision-rule field values only, never
   * text or account IDs. Absent on runs collected before M3-01.
   */
  readonly facts?: readonly CaseFacts[];
}

/** `run_result.result_json` written by the collect consumer (version 2; M1-03's naive results are version 1). */
export type RunResultV2 =
  | { readonly version: 2; readonly kind: 'draft'; readonly cases: number; readonly draft: Draft; readonly mining: MiningAggregates }
  | { readonly version: 2; readonly kind: 'not-enough-signal'; readonly cases: number; readonly refusal: NotEnoughSignal }
  | { readonly version: 2; readonly kind: 'no-dominant-path'; readonly cases: number; readonly refusal: Pick<NoDominantPath, 'N' | 'variants' | 'outliers'> };

export type { BranchRule };

export interface PipelineDeps {
  readonly store: RunStore;
  /** Raw Jira transport, as the app; the consumer wraps it with the counting client. */
  readonly jira: JiraTransport;
  readonly lease?: LeaseOptions;
  readonly enqueue: (queue: string, event: DiscoveryEvent, delayInSeconds?: number) => Promise<void>;
  readonly now?: () => number;
  readonly random?: () => number;
  readonly log?: (line: Record<string, unknown>) => void;
  /** The project's team field (ADR-0033): the project's setting, else the sample's Team field, else null. Absent → no team. */
  readonly teamField?: (projectId: string) => Promise<FieldId | null>;
}

const WARN_OUTCOMES: ReadonlySet<unknown> = new Set(['rate_limited', 'lease_held']);

/**
 * Consumer logs: one allow-listed JSON line per event through `src/adapters/log` (M1-04), always with
 * the runId. `outcome: 'failed'` logs at error level, a requeue at warn.
 */
export const jsonLog = (line: Record<string, unknown>): void => {
  const { event, ...fields } = line;
  const level: LogLevel = fields['outcome'] === 'failed' ? 'error' : WARN_OUTCOMES.has(fields['outcome']) ? 'warn' : 'info';
  writeLog(level, typeof event === 'string' ? event : 'pipeline', fields);
};

/** `run.error_detail`: the code, HTTP status and ID-only request path; never user or exception text. */
export function errorDetail(err: unknown, code: string): string {
  const detail = err instanceof JiraError ? `${err.code} ${err.status ?? '-'} ${err.path.split('?')[0] ?? ''}` : code;
  return detail.slice(0, 500);
}

export interface TeamFieldSources {
  readonly setting: (projectId: ProjectId) => Promise<FieldId | null>;
  readonly sample: (projectId: string) => Promise<FieldId | null>;
}

/** The two sources: the KVS setting and the sample's stored schema. */
export function teamFieldSources(store: KeyValueStore, sample: TeamFieldSources['sample'] = (p) => sampleTeamField(p)): TeamFieldSources {
  return { setting: (projectId) => getProjectTeamField(projectId, store), sample };
}

/**
 * The field discovery reads each case's team from (ADR-0033): the project's setting when set; else, on
 * the live sample project, the sample's Team field (ADR-0031, zero configuration); else none. One KVS
 * read per run, plus the existing sample SQL read only when no setting exists.
 */
export async function projectTeamField(projectId: string, sources: TeamFieldSources = teamFieldSources(forgeKvs)): Promise<FieldId | null> {
  const id = parseProjectId(projectId);
  if (id === null) return null;
  return (await sources.setting(id)) ?? sources.sample(id);
}

export function forgePipelineDeps(): PipelineDeps {
  return {
    store: sqlRunStore(),
    jira: forgeTransport('app'),
    teamField: (projectId) => projectTeamField(projectId),
    enqueue: async (queue, event, delayInSeconds) => {
      await new Queue({ key: queue }).push({ body: { runId: event.runId }, ...(delayInSeconds === undefined ? {} : { delayInSeconds }) });
    },
  };
}

/** Moves the run through `nextRunState`, guarded on its current state; false if the run moved meanwhile. */
export function stepper(store: RunStore, run: RunRow, now: () => number) {
  let state: RunState = run.state;
  return {
    get state(): RunState {
      return state;
    },
    async advance(event: RunEvent, extra?: TransitionExtra): Promise<boolean> {
      const next = nextRunState(state, event);
      if (!next.ok) return false;
      const moved = await store.transition(run.id, state, next.state, now(), extra);
      if (moved) state = next.state;
      return moved;
    },
  };
}

/** Ends a run as `failed` with a code and deletes its `run_active` row; the run row is kept. */
export async function failRun(store: RunStore, run: RunRow, advance: ReturnType<typeof stepper>, code: ErrorCode, detail: string): Promise<void> {
  await advance.advance('fail', { errorCode: code, errorDetail: detail.slice(0, 500) });
  await store.releaseActive(run.procedureId, run.id);
}

/** Queue body parsing: only a string `runId` is accepted. */
export function runIdOf(event: { body?: unknown }): string | null {
  const b = event.body;
  return typeof b === 'object' && b !== null && 'runId' in b && typeof b.runId === 'string' && b.runId.length <= 64 ? b.runId : null;
}
