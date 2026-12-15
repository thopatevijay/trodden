import { useEffect, useState } from 'react';

/** Loading past this long shows `common.loading.slow` (components.md §11, every screen's loading state). */
export const SLOW_MS = 2_000;

/** True once `active` has stayed true for `ms`; false again as soon as it turns false. */
export function useSlow(active: boolean, ms: number = SLOW_MS): boolean {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    setSlow(false);
    if (!active) return undefined;
    const timer = setTimeout(() => setSlow(true), ms);
    return () => clearTimeout(timer);
  }, [active, ms]);
  return active && slow;
}
