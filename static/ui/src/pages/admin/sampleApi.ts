import { invoke, router } from '@forge/bridge';

/** Response shapes of the `sample.*` resolvers (src/handlers/sample/actions.ts). */
export type FailureReason = 'rate_limited' | 'forbidden' | 'stalled' | 'foreign_items' | 'missing_permission' | 'no_transition' | 'workflow_mismatch' | 'transition_refused' | 'edit_refused' | 'other';
/** A project permission the seeder uses (src/domain/sample/permissions.ts). */
export type SeedPermission = 'browse' | 'create' | 'edit' | 'transition' | 'comment';
/** Jira's HTTP status, or the permissions the app lacks, behind a failure (ADR-0021, 2026-12-22). */
export interface FailureDetail {
  httpStatus?: number;
  permissions?: SeedPermission[];
}

export type SampleStatus =
  | { ok: true; state: 'none' }
  | { ok: true; state: 'previous'; key: string; canAdopt: boolean }
  | { ok: true; state: 'seeding' | 'removing'; key: string; done: number; total: number }
  | { ok: true; state: 'ready'; key: string; cases: number; workType: string; simulation: SimulationView }
  | { ok: true; state: 'failed'; key: string; done: number; total: number; reason: FailureReason; during: 'seeding' | 'removing'; detail?: FailureDetail }
  | { ok: true; state: 'removed'; key: string };

/** "Simulate new work" (M3-05): unavailable before v1 is approved; otherwise the newest batch, if any. */
export type SimulationView =
  | { available: false; reason: 'no_version'; size: number; skips: number }
  | { available: true; size: number; skips: number; batch: { state: 'running' | 'done' | 'failed'; done: number; total: number; failed: FailureReason | null; detail?: FailureDetail } | null };

export type SampleError = { ok: false; error: 'not_found' | 'setting_up' | 'exists' | 'no_free_key' | 'not_allowed' | 'jira' | 'not_ready' | 'no_version' };
export type SampleResponse = SampleStatus | SampleError;

export interface SampleApi {
  status(): Promise<SampleResponse>;
  load(): Promise<SampleResponse>;
  resume(): Promise<SampleResponse>;
  remove(): Promise<SampleResponse>;
  adopt(): Promise<SampleResponse>;
  simulate(): Promise<SampleResponse>;
  openProject(key: string): Promise<void>;
}

/** The live API through the Forge bridge. IDs come from the server context, never from here. */
const call = (key: string) => (): Promise<SampleResponse> => invoke<SampleResponse>(key, {}).then((r) => r as SampleResponse);

export const bridgeSampleApi: SampleApi = {
  status: call('sample.status'),
  load: call('sample.load'),
  resume: call('sample.resume'),
  remove: call('sample.remove'),
  adopt: call('sample.adopt'),
  simulate: call('sample.simulate'),
  openProject: (key) => router.navigate(`/browse/${encodeURIComponent(key)}`),
};
