import { forgeKvs } from '../../adapters/kvs/store';
import { getDriftThreshold } from '../../adapters/kvs/settings';
import { recentChecks, type CheckRow } from '../../adapters/sql/checks';
import type { ClientOptions } from '../../adapters/sql/client';
import { decisionsFor, insertAlert } from '../../adapters/sql/drift';
import { getCurrent } from '../../adapters/sql/versions';
import { evaluateDrift, type DriftCheck, type DriftThreshold } from '../../domain/conformance';
import type { ProcedureId } from '../../domain/ids';
import { jsonLog } from './pipeline';

/**
 * Drift evaluation (M3-04), run in M3-03's `afterCheck` hook inside the conformance consumer, so a
 * verdict and its alert land within the same ≤ 2 min. Reads the version's newest checks and its
 * decisions, asks the pure `evaluateDrift` which keys reach k of the last N, and opens each with one
 * guarded insert (an open alert is never duplicated). Logs `DriftAlertRaised` with the procedureId.
 */
export interface DriftDeps {
  readonly client?: ClientOptions;
  readonly threshold?: () => Promise<DriftThreshold>;
  readonly now?: () => number;
  readonly newId?: () => string;
  readonly log?: (line: Record<string, unknown>) => void;
}

/** A stored check as drift reads it. */
export const toDriftCheck = (c: CheckRow): DriftCheck => ({ issueId: c.issueId, resolvedAt: c.resolvedAt, verdict: c.verdict, deviationKeys: c.detail.deviations.map((d) => d.key) });

/** Opens the alerts a version's checks call for; returns how many were opened now. */
export async function evaluateAfterCheck(procedureId: ProcedureId, versionN: number, deps: DriftDeps = {}): Promise<number> {
  const { client = {}, now = Date.now, log = jsonLog } = deps;
  const current = await getCurrent(procedureId, client);
  if (current === null || current.n !== versionN) return 0;
  const threshold = await (deps.threshold ?? (() => getDriftThreshold(forgeKvs)))();
  const [checks, decisions] = await Promise.all([recentChecks(procedureId, versionN, client), decisionsFor(procedureId, versionN, client)]);
  let opened = 0;
  for (const hit of evaluateDrift(checks.map(toDriftCheck), current.approvedAt, decisions, threshold)) {
    const write = await insertAlert({ procedureId, versionN, deviationKey: hit.deviationKey, windowEnd: hit.windowEnd, k: hit.k, windowN: hit.windowN, createdAt: now() }, client, deps.newId);
    if (write !== 'inserted') continue;
    opened++;
    log({ event: 'DriftAlertRaised', procedureId, versionN, deviationKey: hit.deviationKey, count: hit.k, cases: hit.windowN });
  }
  return opened;
}

/** The production hook: drift failures are logged and never fail the check that triggered them. */
export async function driftAfterCheck(procedureId: ProcedureId, versionN: number): Promise<void> {
  try {
    await evaluateAfterCheck(procedureId, versionN);
  } catch {
    jsonLog({ event: 'DriftEvaluate', procedureId, versionN, outcome: 'failed' });
  }
}
