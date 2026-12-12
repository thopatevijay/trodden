/** Response shapes of the project-page resolvers (src/handlers/resolvers/projectPage.ts). */
export type RunState = 'queued' | 'collecting' | 'mining' | 'labelling' | 'drafted' | 'failed';
export type NotFound = { ok: false; error: 'not_found' };
export type NotReady = { state: 'setting_up' } | { state: 'error'; reason: 'setup' | 'jira' };

export interface WorkTypeRow {
  id: string;
  name: string;
  run: { runId: string; state: RunState } | null;
}
export type ListWorkTypes = NotReady | NotFound | { state: 'ready'; canStart: boolean; workTypes: WorkTypeRow[] };
export type StartDiscovery = NotReady | NotFound | { state: 'started'; runId: string; existing: boolean };

export interface DraftView {
  N: number;
  steps: { key: string; name: string; n: number; N: number }[];
  edges: { from: string; to: string; cases: number }[];
}
export type GetRun = NotFound | { state: RunState; casesN: number | null; errorCode: string | null; draft: DraftView | null };

export type RunStatus = NotFound | { state: RunState; step: string | null; casesN: number | null; errorCode: string | null };

export interface Api {
  listWorkTypes(): Promise<ListWorkTypes>;
  /** `discovery.start` (M2-03). */
  startDiscovery(issueTypeId: string): Promise<StartDiscovery>;
  /** `discovery.status`: polled every 2 s while a run is active. */
  status(runId: string): Promise<RunStatus>;
  /** The draft read, once the run is `drafted`. */
  getRun(runId: string): Promise<GetRun>;
}

export const isNotFound = (x: unknown): x is NotFound =>
  typeof x === 'object' && x !== null && 'ok' in x && (x).ok === false;
