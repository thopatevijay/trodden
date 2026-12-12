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

/** The live API; the bridge is imported lazily so tests and the preview never touch it. IDs come from the server context. */
export const bridgeSampleApi: SampleApi = {
  status: async () => (await import('@forge/bridge')).invoke<SampleResponse>('sample.status', {}) as Promise<SampleResponse>,
  load: async () => (await import('@forge/bridge')).invoke<SampleResponse>('sample.load', {}) as Promise<SampleResponse>,
  resume: async () => (await import('@forge/bridge')).invoke<SampleResponse>('sample.resume', {}) as Promise<SampleResponse>,
  remove: async () => (await import('@forge/bridge')).invoke<SampleResponse>('sample.remove', {}) as Promise<SampleResponse>,
  adopt: async () => (await import('@forge/bridge')).invoke<SampleResponse>('sample.adopt', {}) as Promise<SampleResponse>,
  openProject: async (key) => (await import('@forge/bridge')).router.open(`/browse/${encodeURIComponent(key)}`),
};
