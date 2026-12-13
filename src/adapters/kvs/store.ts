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

/**
 * The daily LLM token counter (ADR-0013, ADR-0015): `llm:tokens:<YYYY-MM-DD>`, UTC day. The one
 * definition of the key: M2-06 writes it (in its KVS transaction) and the health panel reads it
 * (BL-01 7649328500: no `llm-tokens:` variant).
 */
export const LLM_TOKENS_KEY_PREFIX = 'llm:tokens:';
export const utcDay = (at: number): string => new Date(at).toISOString().slice(0, 10);
export const llmTokensKey = (at: number): string => `${LLM_TOKENS_KEY_PREFIX}${utcDay(at)}`;

/** The value M2-06 writes under `llmTokensKey`. */
export interface DailyTokens {
  readonly tokensIn: number;
  readonly tokensOut: number;
  readonly calls: number;
}

const count = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.round(v) : 0);

/** Today's counter (UTC), or `null` when no LLM call was counted today. */
export async function dailyTokens(at: number, store: KeyValueStore = forgeKvs): Promise<DailyTokens | null> {
  const v = await store.get<Partial<Record<keyof DailyTokens, unknown>>>(llmTokensKey(at));
  if (v === undefined || v === null || typeof v !== 'object') return null;
  return { tokensIn: count(v.tokensIn), tokensOut: count(v.tokensOut), calls: count(v.calls) };
}
