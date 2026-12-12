/**
 * Test-only fakes for the discovery pipeline: an in-memory lease store with KVS semantics
 * (`FAIL_IF_EXISTS`), and a recording queue. Never used in the product path.
 */
import type { Lease, LeaseStore } from '../kvs/lease';

export function memoryLeaseStore(): LeaseStore & { data: Map<string, Lease> } {
  const data = new Map<string, Lease>();
  return {
    data,
    get: (key) => Promise.resolve(data.get(key)),
    setIfAbsent(key, value) {
      if (data.has(key)) return Promise.reject(new Error('KEY_ALREADY_EXISTS'));
      data.set(key, value);
      return Promise.resolve();
    },
    delete(key) {
      data.delete(key);
      return Promise.resolve();
    },
  };
}

export interface Pushed {
  readonly queue: string;
  readonly body: Record<string, unknown>;
  readonly delayInSeconds?: number;
}

/** Records every push with its exact body, as `Queue.push({ body, delayInSeconds })` would send it. */
export function recordingQueue(): { pushed: Pushed[]; enqueue: (queue: string, event: { runId: string }, delayInSeconds?: number) => Promise<void> } {
  const pushed: Pushed[] = [];
  return {
    pushed,
    enqueue(queue, event, delayInSeconds) {
      pushed.splice(pushed.length, 0, { queue, body: { runId: event.runId }, ...(delayInSeconds === undefined ? {} : { delayInSeconds }) });
      return Promise.resolve();
    },
  };
}
