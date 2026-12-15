import { kvs } from '@forge/kvs';
import { DEFAULT_DISPLAY_SETTINGS, type DisplaySettings } from '../../domain/privacy/display';
import { parseFieldId, type FieldId, type ProcedureId, type ProjectId } from '../../domain/ids';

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
 * "Suggest from comments" (M3-08, ADR-0020, ADR-0026): per procedure, off by default, under its own key
 * `settings:procedure:<procedureId>:comments` so it never overwrites the display settings above.
 */
export const suggestSettingKey = (id: ProcedureId): string => `${procedureSettingsKey(id)}:comments`;

export async function getSuggestFromComments(id: ProcedureId, store: KeyValueStore = forgeKvs): Promise<boolean> {
  const v = await store.get<{ on?: unknown }>(suggestSettingKey(id));
  return v?.on === true;
}

export async function setSuggestFromComments(id: ProcedureId, on: boolean, store: KeyValueStore = forgeKvs): Promise<boolean> {
  await store.set(suggestSettingKey(id), { on });
  return on;
}

/**
 * The project's team field (ADR-0033): `settings:project:<projectId>:teamField` → `{ fieldId }`, the
 * field ID only, never its name (ADR-0024). Absent, null or not a field ID → no setting.
 */
export const projectTeamFieldKey = (projectId: ProjectId): string => `settings:project:${projectId}:teamField`;

export async function getProjectTeamField(projectId: ProjectId, store: KeyValueStore = forgeKvs): Promise<FieldId | null> {
  const v = await store.get<{ fieldId?: unknown }>(projectTeamFieldKey(projectId));
  return parseFieldId(v?.fieldId);
}

/** Stores the choice (`null` clears it); the caller has already checked who may change it and the field type. */
export async function setProjectTeamField(projectId: ProjectId, fieldId: FieldId | null, store: KeyValueStore = forgeKvs): Promise<FieldId | null> {
  await store.set(projectTeamFieldKey(projectId), { fieldId });
  return fieldId;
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
