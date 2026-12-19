import { Filter, FilterConditions, kvs } from '@forge/kvs';
import { parseThreshold, type DriftThreshold } from '../../domain/conformance/drift';
import { llmTokensKey, type DailyTokens, type KeyValueStore, forgeKvs } from './store';

/**
 * Install-wide LLM governance settings (ADR-0013): the kill switch, the daily token cap and the daily
 * token counter. Setters are called only from resolvers that check the site admin as the user
 * (`src/handlers/resolvers/settings.ts`); consumers and the harness only read.
 */

export const KILL_SWITCH_KEY = 'settings:killSwitch';
export const DAILY_TOKEN_CAP_KEY = 'settings:dailyTokenCap';
/** The owner-approved budget (M0-00, #2; caps per ADR-0013): 400k tokens per installation per UTC day, about $0.30. */
export const DEFAULT_DAILY_TOKEN_CAP = 400_000;

export async function getKillSwitch(store: KeyValueStore = forgeKvs): Promise<boolean> {
  return (await store.get<unknown>(KILL_SWITCH_KEY)) === true;
}

export async function setKillSwitch(on: boolean, store: KeyValueStore = forgeKvs): Promise<boolean> {
  await store.set(KILL_SWITCH_KEY, on);
  return on;
}

/** Drift threshold (M3-04): raise an alert when a change appears in k of the last N cases; default 3 of 10. */
export const DRIFT_THRESHOLD_KEY = 'settings:drift';

export async function getDriftThreshold(store: KeyValueStore = forgeKvs): Promise<DriftThreshold> {
  return parseThreshold(await store.get<unknown>(DRIFT_THRESHOLD_KEY));
}

export async function getDailyTokenCap(store: KeyValueStore = forgeKvs): Promise<number> {
  const v = await store.get<unknown>(DAILY_TOKEN_CAP_KEY);
  return typeof v === 'number' && Number.isInteger(v) && v >= 0 ? v : DEFAULT_DAILY_TOKEN_CAP;
}

export async function setDailyTokenCap(cap: number, store: KeyValueStore = forgeKvs): Promise<number> {
  if (!Number.isInteger(cap) || cap < 0) throw new RangeError('dailyTokenCap must be a whole number ≥ 0');
  await store.set(DAILY_TOKEN_CAP_KEY, cap);
  return cap;
}

// ---- The daily counter: `llm:tokens:<YYYY-MM-DD UTC>` (store.ts) in the `llm-tokens` entity -----------

/** The custom entity holding the counter (manifest `app.storage.entities`). */
export const TOKENS_ENTITY = 'llm-tokens';

/** A counter row: the `DailyTokens` the health panel reads, plus the version the transaction checks. */
export interface CounterRow extends DailyTokens {
  readonly version: number;
}

/**
 * The KVS operations the counter needs. `commit` writes `next` in one KVS transaction only if the
 * stored version is still `expected` (`null`: the key must not exist yet), and reports a conflict
 * otherwise. Tests pass an in-memory store with the same semantics.
 */
export interface CounterStore {
  read(key: string): Promise<CounterRow | undefined>;
  commit(key: string, next: CounterRow, expected: number | null): Promise<'ok' | 'conflict'>;
}

/** Forge KVS rejects a transaction whose condition fails; any such rejection is a conflict to retry. */
const isConflict = (err: unknown): boolean => {
  const code = typeof err === 'object' && err !== null && 'code' in err && typeof err.code === 'string' ? err.code : '';
  return /CONDITION|CONFLICT|TRANSACTION|PRECONDITION/i.test(code);
};

export const forgeCounterStore: CounterStore = {
  read: async (key) => (await kvs.entity<CounterRow>(TOKENS_ENTITY).get(key)) ?? undefined,
  commit: async (key, next, expected) => {
    const conditions = new Filter<CounterRow>().and('version', expected === null ? FilterConditions.notExists() : FilterConditions.equalTo(expected));
    try {
      await kvs.transact().set<CounterRow>(key, next, { entityName: TOKENS_ENTITY, conditions }).execute();
      return 'ok';
    } catch (err: unknown) {
      if (isConflict(err)) return 'conflict';
      throw err;
    }
  },
};

const whole = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.round(v) : 0);

/** Today's counter (UTC); zeros when nothing was counted. */
export async function tokensToday(at: number, store: CounterStore = forgeCounterStore): Promise<DailyTokens> {
  const row = await store.read(llmTokensKey(at));
  return { tokensIn: whole(row?.tokensIn), tokensOut: whole(row?.tokensOut), calls: whole(row?.calls) };
}

/** The same value as a `KeyValueStore` read, for `dailyTokens()` in the health panel. */
export const counterAsKvs = (store: CounterStore = forgeCounterStore): KeyValueStore => ({
  get: async <T>(key: string) => (await store.read(key)) as T | undefined,
  set: () => Promise.reject(new Error('the token counter is written only by addTokens')),
});

export const COUNTER_ATTEMPTS = 8;

/**
 * Adds one call's usage to today's counter: read, then a conditional write in one KVS transaction,
 * retried on conflict so concurrent calls both land. Returns the new totals.
 */
export async function addTokens(at: number, usage: { tokensIn: number; tokensOut: number }, store: CounterStore = forgeCounterStore, attempts: number = COUNTER_ATTEMPTS): Promise<DailyTokens> {
  const key = llmTokensKey(at);
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    const row = await store.read(key);
    const next: CounterRow = {
      tokensIn: whole(row?.tokensIn) + whole(usage.tokensIn),
      tokensOut: whole(row?.tokensOut) + whole(usage.tokensOut),
      calls: whole(row?.calls) + 1,
      version: whole(row?.version) + 1,
    };
    if ((await store.commit(key, next, row === undefined ? null : whole(row.version))) === 'ok') return next;
  }
  throw new Error('token counter: too many conflicts');
}
