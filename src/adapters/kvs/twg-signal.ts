import type { StoredSignal } from '../../domain/delivery/access-signal';
import type { ProcedureId } from '../../domain/ids';
import { forgeKvs, type KeyValueStore } from './store';

/**
 * The Teamwork Graph access signal per procedure version (ADR-0034): `twg:signal:<procedureId>:<versionN>`
 * → `{ sig, at }`, `at` = the last full re-list (epoch ms). Written only by the hourly sweep, after the
 * re-list and the enqueue succeeded. Absent or malformed → `null`, which re-lists.
 */
export const twgSignalKey = (procedureId: ProcedureId | string, versionN: number): string => `twg:signal:${procedureId}:${versionN}`;

export async function getTwgSignal(procedureId: ProcedureId | string, versionN: number, store: KeyValueStore = forgeKvs): Promise<StoredSignal | null> {
  const v = await store.get<{ sig?: unknown; at?: unknown }>(twgSignalKey(procedureId, versionN));
  return typeof v?.sig === 'string' && typeof v.at === 'number' && Number.isFinite(v.at) ? { sig: v.sig, at: v.at } : null;
}

export async function setTwgSignal(procedureId: ProcedureId | string, versionN: number, s: StoredSignal, store: KeyValueStore = forgeKvs): Promise<void> {
  await store.set(twgSignalKey(procedureId, versionN), { sig: s.sig, at: s.at });
}
