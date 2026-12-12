import { describe, expect, it, vi } from 'vitest';
import { memoryLeaseStore } from '../sql/pipeline.fakes';
import { acquireLease, DEFAULT_LEASE_MS, LEASE_KEY, releaseLease } from './lease';

vi.mock('@forge/kvs', () => ({ kvs: {} }));

describe('discovery lease', () => {
  it('is acquired once; a second run finds it held', async () => {
    const store = memoryLeaseStore();
    expect(await acquireLease('run-a', { store, now: () => 0 })).toBe('acquired');
    expect(store.data.get(LEASE_KEY)).toEqual({ owner: 'run-a', expiresAt: DEFAULT_LEASE_MS });
    expect(await acquireLease('run-b', { store, now: () => 1_000 })).toBe('held');
    expect(await acquireLease('run-a', { store, now: () => 1_000 })).toBe('acquired');
  });

  it('an expired lease is taken over', async () => {
    const store = memoryLeaseStore();
    await acquireLease('run-a', { store, now: () => 0 });
    expect(await acquireLease('run-b', { store, now: () => DEFAULT_LEASE_MS + 1 })).toBe('acquired');
    expect(store.data.get(LEASE_KEY)?.owner).toBe('run-b');
  });

  it('a lost race for the key is "held" when another live run now owns it', async () => {
    const store = memoryLeaseStore();
    const racing = { ...store, get: vi.fn().mockResolvedValueOnce(undefined).mockResolvedValue({ owner: 'run-x', expiresAt: 10_000 }), setIfAbsent: () => Promise.reject(new Error('KEY_ALREADY_EXISTS')) };
    expect(await acquireLease('run-a', { store: racing, now: () => 0 })).toBe('held');
  });

  it('a write failure with no other owner is a real error', async () => {
    const broken = { ...memoryLeaseStore(), setIfAbsent: () => Promise.reject(new Error('KVS down')) };
    await expect(acquireLease('run-a', { store: broken, now: () => 0 })).rejects.toThrow('KVS down');
  });

  it('is released only by its owner', async () => {
    const store = memoryLeaseStore();
    await acquireLease('run-a', { store, now: () => 0 });
    await releaseLease('run-b', { store });
    expect(store.data.has(LEASE_KEY)).toBe(true);
    await releaseLease('run-a', { store });
    expect(store.data.has(LEASE_KEY)).toBe(false);
  });
});
