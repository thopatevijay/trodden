import { kvs } from '@forge/kvs';
import { DEFAULT_DISPLAY_SETTINGS, type DisplaySettings } from '../../domain/privacy/display';
import type { ProcedureId } from '../../domain/ids';

/** The part of `@forge/kvs` this app uses; tests pass an in-memory map. */
export interface KeyValueStore {
  get<T>(key: string): Promise<T | undefined>;
  set<T>(key: string, value: T): Promise<void>;
}

export const forgeKvs: KeyValueStore = {
  get: <T>(key: string) => kvs.get<T>(key),
  set: <T>(key: string, value: T) => kvs.set<T>(key, value),
};

/** Per-procedure display settings (ADR-0026): `settings:procedure:<procedureId>`. */
export const procedureSettingsKey = (id: ProcedureId): string => `settings:procedure:${id}`;

export async function getProcedureSettings(id: ProcedureId, store: KeyValueStore = forgeKvs): Promise<DisplaySettings> {
  const v = await store.get<Partial<DisplaySettings>>(procedureSettingsKey(id));
  return { showNames: v?.showNames === true ? true : DEFAULT_DISPLAY_SETTINGS.showNames };
}

export async function setShowNames(id: ProcedureId, showNames: boolean, store: KeyValueStore = forgeKvs): Promise<DisplaySettings> {
  const next: DisplaySettings = { showNames };
  await store.set(procedureSettingsKey(id), next);
  return next;
}
