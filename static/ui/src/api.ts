import { invoke } from '@forge/bridge';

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

export interface Api {
  listWorkTypes(): Promise<ListWorkTypes>;
  startDiscovery(issueTypeId: string): Promise<StartDiscovery>;
  getRun(runId: string): Promise<GetRun>;
}

export const isNotFound = (x: unknown): x is NotFound =>
  typeof x === 'object' && x !== null && 'ok' in x && (x).ok === false;

/** The live API through the Forge bridge. IDs come from the Forge context on the server, never from here. */
export const bridgeApi: Api = {
  listWorkTypes: () => invoke<ListWorkTypes>('listWorkTypes', {}).then((r) => r as ListWorkTypes),
  startDiscovery: (issueTypeId) => invoke<StartDiscovery>('startDiscovery', { issueTypeId }).then((r) => r as StartDiscovery),
  getRun: (runId) => invoke<GetRun>('getRun', { runId }).then((r) => r as GetRun),
};
