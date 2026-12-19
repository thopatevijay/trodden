import { describe, expect, it, vi } from 'vitest';

vi.mock('@forge/kvs', () => ({ kvs: {}, Filter: class {}, FilterConditions: {} }));

const { addTokens, counterAsKvs, DEFAULT_DAILY_TOKEN_CAP, getDailyTokenCap, getKillSwitch, setDailyTokenCap, setKillSwitch, tokensToday } = await import('./settings');
const { dailyTokens, llmTokensKey } = await import('./store');
type CounterRow = import('./settings').CounterRow;
type CounterStore = import('./settings').CounterStore;

const memoryKvs = () => {
  const m = new Map<string, unknown>();
  return { m, get: <T>(k: string) => Promise.resolve(m.get(k) as T | undefined), set: <T>(k: string, v: T) => (m.set(k, v), Promise.resolve()) };
};

/** An entity store whose commit is a compare-and-set on `version`, like the KVS transaction condition. */
function casStore() {
  const rows = new Map<string, CounterRow>();
  let conflicts = 0;
  const store: CounterStore = {
    read: (key) => Promise.resolve(rows.get(key)),
    commit: (key, next, expected) => {
      const current = rows.get(key);
      const ok = expected === null ? current === undefined : current?.version === expected;
      if (!ok) {
        conflicts += 1;
        return Promise.resolve('conflict');
      }
      rows.set(key, next);
      return Promise.resolve('ok');
    },
  };
  return { store, rows, conflicts: () => conflicts };
}

const AT = Date.UTC(2026, 11, 13, 10);

describe('kill switch and daily cap', () => {
  it('kill switch defaults off and round-trips', async () => {
    const s = memoryKvs();
    expect(await getKillSwitch(s)).toBe(false);
    await setKillSwitch(true, s);
    expect(await getKillSwitch(s)).toBe(true);
    expect(s.m.get('settings:killSwitch')).toBe(true);
  });

  it('daily cap defaults to the approved budget (400k, ADR-0013) and rejects junk', async () => {
    const s = memoryKvs();
    expect(DEFAULT_DAILY_TOKEN_CAP).toBe(400_000);
    expect(await getDailyTokenCap(s)).toBe(400_000);
    await setDailyTokenCap(1000, s);
    expect(await getDailyTokenCap(s)).toBe(1000);
    await expect(setDailyTokenCap(-1, s)).rejects.toThrow(RangeError);
    s.m.set('settings:dailyTokenCap', 'lots');
    expect(await getDailyTokenCap(s)).toBe(400_000);
  });
});

describe('daily token counter (KVS transaction, retried on conflict)', () => {
  it('writes llm:tokens:<UTC day> with the DailyTokens shape the health panel reads', async () => {
    const { store, rows } = casStore();
    await addTokens(AT, { tokensIn: 100, tokensOut: 20 }, store);
    expect([...rows.keys()]).toEqual(['llm:tokens:2026-12-13']);
    expect(llmTokensKey(AT)).toBe('llm:tokens:2026-12-13');
    expect(await tokensToday(AT, store)).toEqual({ tokensIn: 100, tokensOut: 20, calls: 1 });
    expect(await dailyTokens(AT, counterAsKvs(store))).toEqual({ tokensIn: 100, tokensOut: 20, calls: 1 });
  });

  it('two concurrent increments both land: the loser of the race retries', async () => {
    const { store, conflicts } = casStore();
    // Both read before either writes: one commit conflicts and is retried with the fresh value.
    let gate: () => void = () => undefined;
    const bothRead = new Promise<void>((r) => (gate = r));
    let reads = 0;
    const racing: CounterStore = {
      read: async (key) => {
        const v = await store.read(key);
        reads += 1;
        if (reads === 2) gate();
        if (reads <= 2) await bothRead;
        return v;
      },
      commit: (k, n, e) => store.commit(k, n, e),
    };
    await Promise.all([addTokens(AT, { tokensIn: 10, tokensOut: 1 }, racing), addTokens(AT, { tokensIn: 30, tokensOut: 3 }, racing)]);
    expect(conflicts()).toBe(1);
    expect(await tokensToday(AT, store)).toEqual({ tokensIn: 40, tokensOut: 4, calls: 2 });
  });

  it('gives up after the attempt limit instead of looping forever', async () => {
    const always: CounterStore = { read: () => Promise.resolve(undefined), commit: () => Promise.resolve('conflict') };
    await expect(addTokens(AT, { tokensIn: 1, tokensOut: 1 }, always, 3)).rejects.toThrow('too many conflicts');
  });
});
