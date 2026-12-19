import { useCallback, useEffect, useState } from 'react';

/**
 * Waits before each automatic retry of a panel's failed load: 2, 4, 8, 16 and 16 s, 46 s in all. That
 * outlasts a migration run that exhausts its backoff, the 30 s a container keeps that failure, and the
 * next run (ADR-0023 amendment 2026-12-19, M4-GATE #51: a fresh install left two admin panels red until
 * a click, although the backend was ready about 30 s later).
 */
export const AUTO_RETRY_DELAYS_MS: readonly number[] = [2_000, 4_000, 8_000, 16_000, 16_000];

/**
 * While `failed`, calls `reload` after the next delay, until the delays run out. `retrying` is true
 * while another automatic retry is still due: the panel then shows its loading state, not the error.
 * `reset` (the panel's Try again) starts a fresh set. `reload` must be stable (`useCallback`).
 */
export function useAutoRetry(failed: boolean, reload: () => void, delays: readonly number[] = AUTO_RETRY_DELAYS_MS): { retrying: boolean; reset: () => void } {
  const [used, setUsed] = useState(0);
  const retrying = failed && used < delays.length;
  useEffect(() => {
    if (!retrying) return undefined;
    const timer = setTimeout(() => {
      setUsed((n) => n + 1);
      reload();
    }, delays[used]);
    return () => clearTimeout(timer);
  }, [retrying, used, reload, delays]);
  const reset = useCallback(() => setUsed(0), []);
  return { retrying, reset };
}
