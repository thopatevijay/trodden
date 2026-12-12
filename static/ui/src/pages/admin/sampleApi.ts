import { invoke, router } from '@forge/bridge';

/** Response shapes of the `sample.*` resolvers (src/handlers/sample/actions.ts). */
export type FailureReason = 'rate_limited' | 'forbidden' | 'stalled' | 'foreign_items' | 'other';

export type SampleStatus =
  | { ok: true; state: 'none' }
  | { ok: true; state: 'previous'; key: string; canAdopt: boolean }
  | { ok: true; state: 'seeding' | 'removing'; key: string; done: number; total: number }
  | { ok: true; state: 'ready'; key: string; cases: number; workType: string }
  | { ok: true; state: 'failed'; key: string; done: number; total: number; reason: FailureReason; during: 'seeding' | 'removing' }
  | { ok: true; state: 'removed'; key: string };

export type SampleError = { ok: false; error: 'not_found' | 'setting_up' | 'exists' | 'no_free_key' | 'not_allowed' | 'jira' };
export type SampleResponse = SampleStatus | SampleError;

export interface SampleApi {
  status(): Promise<SampleResponse>;
  load(): Promise<SampleResponse>;
  resume(): Promise<SampleResponse>;
  remove(): Promise<SampleResponse>;
  adopt(): Promise<SampleResponse>;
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
  openProject: (key) => router.navigate(`/browse/${encodeURIComponent(key)}`),
};
