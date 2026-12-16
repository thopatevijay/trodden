import type { ProcedureId } from '../../domain/ids';
import { forgeKvs, type KeyValueStore } from './store';

/**
 * The reconciler's watermark per procedure version (ADR-0020, design response to M3-11):
 * `reconcile:watermark:<procedureId>:<versionN>` → `{ at }` (epoch ms). A new version starts with
 * none, so its first pass reads from approval. Written only by the one hourly trigger.
 */
export const watermarkKey = (procedureId: ProcedureId, versionN: number): string => `reconcile:watermark:${procedureId}:${versionN}`;

export async function getWatermark(procedureId: ProcedureId, versionN: number, store: KeyValueStore = forgeKvs): Promise<number | null> {
  const v = await store.get<{ at?: unknown }>(watermarkKey(procedureId, versionN));
  const at = v?.at;
  return typeof at === 'number' && Number.isFinite(at) ? at : null;
}

export async function setWatermark(procedureId: ProcedureId, versionN: number, at: number, store: KeyValueStore = forgeKvs): Promise<void> {
  await store.set(watermarkKey(procedureId, versionN), { at });
}
