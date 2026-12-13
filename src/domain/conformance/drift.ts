/**
 * Drift (architecture §2, ADR-0029, M3-04): a deviation key that appears in k of the last N checks of
 * a version raises an alert. Pure: the checks come in, the keys that should alert come out. Counts are
 * counted from the checks only; nothing is inferred.
 *
 * - Each key has its own window: the last N checks resolved after the later of `approved_at` and that
 *   key's latest reconfirm (or revise) time. `workflow_changed` checks never count (ADR-0024).
 * - A key marked `exception` for the version never alerts; a check whose only deviations are
 *   exceptions counts as conforming for the rate.
 * - `window_end` is the newest check's `resolved_at` in the window: the alert's idempotency key.
 */
import type { Verdict } from './replay';

export interface DriftThreshold {
  /** Checks containing the key needed to alert. */
  readonly k: number;
  /** Window size: the last N eligible checks. */
  readonly n: number;
}

export const DEFAULT_DRIFT: DriftThreshold = { k: 3, n: 10 };
export const DRIFT_N_RANGE = { min: 3, max: 50 } as const;

/** A check as drift reads it: IDs, time, verdict and deviation keys only. */
export interface DriftCheck {
  readonly issueId: string;
  readonly resolvedAt: number;
  readonly verdict: Verdict;
  readonly deviationKeys: readonly string[];
}

/** The owner's decisions so far on this version. */
export interface DriftDecisions {
  /** Per key: the latest reconfirm or revise time; that key's window restarts after it. */
  readonly restartAt: Readonly<Record<string, number>>;
  /** Keys accepted as exceptions for this version. */
  readonly exceptions: ReadonlySet<string>;
}

export const NO_DECISIONS: DriftDecisions = { restartAt: {}, exceptions: new Set() };

export interface DriftWindow {
  readonly deviationKey: string;
  /** Checks in the window, oldest first. */
  readonly checks: readonly DriftCheck[];
  /** Of them, those with the key. */
  readonly deviated: readonly DriftCheck[];
  /** `resolved_at` of the newest check in the window; null for an empty window. */
  readonly windowEnd: number | null;
}

export interface DriftHit {
  readonly deviationKey: string;
  /** Checks in the window with the key. */
  readonly k: number;
  /** Checks in the window. */
  readonly windowN: number;
  readonly windowEnd: number;
}

/** A valid threshold: whole numbers, N in 3–50, k in 1–N; anything else falls back to the default. */
export function parseThreshold(raw: unknown): DriftThreshold {
  if (typeof raw !== 'object' || raw === null) return DEFAULT_DRIFT;
  const { k, n } = raw as { k?: unknown; n?: unknown };
  const whole = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v);
  if (!whole(k) || !whole(n) || n < DRIFT_N_RANGE.min || n > DRIFT_N_RANGE.max || k < 1 || k > n) return DEFAULT_DRIFT;
  return { k, n };
}

const byResolved = (a: DriftCheck, b: DriftCheck): number => a.resolvedAt - b.resolvedAt || (a.issueId < b.issueId ? -1 : a.issueId > b.issueId ? 1 : 0);

/** The window of one key: the last `n` comparable checks resolved after the key's restart point. */
export function windowFor(deviationKey: string, checks: readonly DriftCheck[], approvedAt: number, decisions: DriftDecisions, n: number): DriftWindow {
  const after = Math.max(approvedAt, decisions.restartAt[deviationKey] ?? approvedAt);
  const eligible = checks.filter((c) => c.verdict !== 'workflow_changed' && c.resolvedAt > after).sort(byResolved);
  const window = eligible.slice(-n);
  const last = window[window.length - 1];
  return { deviationKey, checks: window, deviated: window.filter((c) => c.deviationKeys.includes(deviationKey)), windowEnd: last === undefined ? null : last.resolvedAt };
}

/** The deviation keys that should have an open alert now, sorted by key. */
export function evaluateDrift(checks: readonly DriftCheck[], approvedAt: number, decisions: DriftDecisions, threshold: DriftThreshold = DEFAULT_DRIFT): DriftHit[] {
  const keys = [...new Set(checks.filter((c) => c.verdict === 'deviating').flatMap((c) => c.deviationKeys))].filter((key) => !decisions.exceptions.has(key)).sort();
  const hits: DriftHit[] = [];
  for (const key of keys) {
    const w = windowFor(key, checks, approvedAt, decisions, threshold.n);
    if (w.windowEnd !== null && w.deviated.length >= threshold.k) hits.push({ deviationKey: key, k: w.deviated.length, windowN: w.checks.length, windowEnd: w.windowEnd });
  }
  return hits;
}

/** The verdict a check counts as once exceptions apply: deviating only by exception keys → conforming. */
export function effectiveVerdict(check: DriftCheck, exceptions: ReadonlySet<string>): Verdict {
  if (check.verdict !== 'deviating') return check.verdict;
  return check.deviationKeys.every((k) => exceptions.has(k)) ? 'conforming' : 'deviating';
}
