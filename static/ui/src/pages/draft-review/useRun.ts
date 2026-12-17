import { useCallback, useEffect, useState } from 'react';
import { isNotFound, type Api, type NotFound, type RunStatus } from '../../api';
import { isTerminal, POLL_MS } from './model';
import type { DraftGet } from './types';

export type RunView =
  | { readonly kind: 'loading' }
  | { readonly kind: 'error' }
  | { readonly kind: 'not-found' }
  | { readonly kind: 'active'; readonly status: Exclude<RunStatus, NotFound> }
  | { readonly kind: 'done'; readonly draft: DraftGet };

/**
 * Polls `discovery.status` every 2 s while the run is active (ADR-0010) and stops on a terminal state
 * (`drafted` or `failed`, which includes "not enough signal"); then reads `draft.get` once. Nothing is
 * read while `enabled` is false: the approved view renders the stored version and never reads the
 * run's draft (M4-09).
 */
export function useRun(api: Api, runId: string, interval = POLL_MS, enabled = true): { view: RunView; retry: () => void } {
  const [view, setView] = useState<RunView>({ kind: 'loading' });
  const [tick, setTick] = useState(0);

  const load = useCallback(async (): Promise<RunView> => {
    const st = await api.status(runId);
    if (isNotFound(st)) return { kind: 'not-found' };
    if (!isTerminal(st.state)) return { kind: 'active', status: st };
    const draft = await api.draft(runId);
    return isNotFound(draft) ? { kind: 'not-found' } : { kind: 'done', draft };
  }, [api, runId]);

  useEffect(() => {
    if (!enabled) return undefined;
    let live = true;
    load().then(
      (v) => live && setView(v),
      () => live && setView({ kind: 'error' }),
    );
    return () => {
      live = false;
    };
  }, [load, tick, enabled]);

  useEffect(() => {
    if (view.kind !== 'active') return undefined;
    const timer = setTimeout(() => setTick((n) => n + 1), interval);
    return () => clearTimeout(timer);
  }, [view, interval]);

  const retry = useCallback(() => {
    setView({ kind: 'loading' });
    setTick((n) => n + 1);
  }, []);
  return { view, retry };
}
