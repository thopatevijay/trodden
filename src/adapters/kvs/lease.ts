import { kvs } from '@forge/kvs';

/**
 * The app-wide discovery concurrency lease (ADR-0005): one KVS key whose value names the owning run
 * and its expiry. Taken with a conditional write (`keyPolicy: 'FAIL_IF_EXISTS'`) and a TTL, so a lost
 * holder frees the key on its own; an expired lease that is still readable is taken over. Released
 * in `finally` by its owner only.
 */
export const LEASE_KEY = 'lease:discovery';
export const DEFAULT_LEASE_MS = 15 * 60 * 1000;

export interface Lease {
  readonly owner: string;
  readonly expiresAt: number;
}

/** The KVS calls the lease needs; tests pass an in-memory store with the same semantics. */
export interface LeaseStore {
  get(key: string): Promise<Lease | undefined>;
  /** Writes only if the key is absent; throws if it exists. */
  setIfAbsent(key: string, value: Lease, ttlMs: number): Promise<void>;
  delete(key: string): Promise<void>;
}

export const forgeLeaseStore: LeaseStore = {
  get: (key) => kvs.get<Lease>(key),
  setIfAbsent: (key, value, ttlMs) => kvs.set<Lease>(key, value, { keyPolicy: 'FAIL_IF_EXISTS', ttl: { value: Math.max(1, Math.ceil(ttlMs / 1000)), unit: 'SECONDS' } }),
  delete: (key) => kvs.delete(key),
};

export interface LeaseOptions {
  readonly store?: LeaseStore;
  readonly now?: () => number;
  readonly ttlMs?: number;
}

export type Acquired = 'acquired' | 'held';

/** Takes the lease for `runId`, or reports it `held` by another live run. Never waits. */
export async function acquireLease(runId: string, options: LeaseOptions = {}): Promise<Acquired> {
  const { store = forgeLeaseStore, now = Date.now, ttlMs = DEFAULT_LEASE_MS } = options;
  const current = await store.get(LEASE_KEY);
  if (current !== undefined) {
    if (current.owner === runId) return 'acquired';
    if (current.expiresAt > now()) return 'held';
    await store.delete(LEASE_KEY); // expired but still readable: take it over
  }
  try {
    await store.setIfAbsent(LEASE_KEY, { owner: runId, expiresAt: now() + ttlMs }, ttlMs);
    return 'acquired';
  } catch (err: unknown) {
    // Lost a race for the key: held if another live run now owns it; anything else is a real error.
    const winner = await store.get(LEASE_KEY);
    if (winner !== undefined && winner.owner !== runId && winner.expiresAt > now()) return 'held';
    if (winner?.owner === runId) return 'acquired';
    throw err;
  }
}

/** Releases the lease if `runId` still owns it. */
export async function releaseLease(runId: string, options: LeaseOptions = {}): Promise<void> {
  const store = options.store ?? forgeLeaseStore;
  const current = await store.get(LEASE_KEY);
  if (current?.owner === runId) await store.delete(LEASE_KEY);
}
